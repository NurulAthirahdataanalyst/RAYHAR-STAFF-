import { writePrintDocument } from '@/utils/security';
import { jsPDF } from "jspdf";
import html2canvas from "html2canvas";
import { useEffect, useState, useCallback, useRef, useMemo } from "react";
import { TableScrollTopButton } from "@/components/shared/TableScrollTopButton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MonthPicker } from "@/components/shared/MonthPicker";
import { CustomDatePicker } from "@/components/ui/custom-date-picker";
import { Calendar } from "@/components/ui/calendar";
import { useToast } from "@/hooks/use-toast";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter, DialogDescription } from "@/components/ui/dialog";
import { Loader2, Clock, Fingerprint, Hand, Timer, MapPin, History, Home, SlidersHorizontal, Download, ChevronDown, FileText, FileSpreadsheet, Sparkles, CalendarDays, Coffee } from "lucide-react";
import { API_BASE_URL, getActiveCompanyId } from "@/config/api";
import { useAuth } from "@/contexts/AuthContext";
import { RayharCameraModal } from "@/components/attendance/RayharCameraModal";
import { AttendanceVerificationModal, getVerificationBadgeProps } from "@/components/attendance/AttendanceVerificationModal";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import PageActions from "@/components/layout/PageActions";
import {
  calculateLateWorkingHour,
  calculateMonthlyBreakMinutes,
  calculateSessionWorkingMinutes,
  calculateTotalRestMinutes,
  calculateTotalWorkingHoursFormatted,
  formatDurationHHMM,
  formatRestDuration,
  parseTimeToMinutes
} from "@/utils/workingHoursCalculator";
import { downloadXlsxFile } from "@/utils/xlsxExport";
import { getHalfDayStatusMeta } from "@/utils/leaveFormat";

const branchNameMap: Record<string, string> = {
  HQ: "Rayhar HQ", KMM: "Kemaman", TGG: "Kuala Terengganu", CNH: "Chendering",
  KBG: "Kota Bharu", DGN: "Dungun", JTH: "Jertih", KBR: "Kota Bharu",
  RMP: "Rantau Panjang", MZM: "Marang", TWU: "Tawau", AOR: "Alor Setar",
  BTM: "Bertam", KKS: "Kuala Kangsar", SHA: "Shah Alam", BBB: "Bandar Baru Bangi",
  KUL: "Kuala Lumpur", IPH: "Ipoh", MJG: "Manjung", MLK: "Melaka",
  SNS: "Seremban", JB: "Johor Bharu", BTP: "Batu Pahat"
};

function getBranchFullName(code: string) {
  if (!code) return 'N/A';
  // Sometimes code might already be full or have extra characters, just in case
  const c = code.toUpperCase();
  return branchNameMap[c] ? `${c} - ${branchNameMap[c]}` : code;
}

const formatAttendanceTime = (value: unknown) => {
  if (!value) return "--:--";

  try {
    let dateStr = typeof value === "string" ? value : String(value);
    
    // The backend stores times in UTC, but the MySQL/PG adapter might return them without a 'Z'.
    // So if the string doesn't end with Z and doesn't specify an offset, append 'Z' so the browser 
    // correctly interprets it as UTC and adds the local timezone offset (e.g. +8 hours for Malaysia).
    if (typeof value === "string") {
      dateStr = dateStr.replace(" ", "T");
      if (!dateStr.endsWith("Z") && !dateStr.includes("+") && (dateStr.length < 19 || !dateStr.substring(10).includes("-"))) {
        dateStr += "Z";
      }
    }

    const parsed = value instanceof Date ? value : new Date(dateStr);

    if (Number.isNaN(parsed.getTime())) return "--:--";

    return parsed.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch (e) {
    return "--:--";
  }
};

const formatFullDateTime = (value: unknown) => {
  if (!value) return "-";
  
  try {
    let dateStr = typeof value === "string" ? value : String(value);
    
    if (typeof value === "string") {
      dateStr = dateStr.replace(" ", "T");
      if (!dateStr.endsWith("Z") && !dateStr.includes("+") && (dateStr.length < 19 || !dateStr.substring(10).includes("-"))) {
        dateStr += "Z";
      }
    }

    const parsed = value instanceof Date ? value : new Date(dateStr);

    if (Number.isNaN(parsed.getTime())) return "-";

    return parsed.toLocaleDateString([], {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  } catch (e) {
    return "-";
  }
};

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

export default function Attendance() {
  const [loading, setLoading] = useState(false);
  const [initialFetch, setInitialFetch] = useState(true);
  const [currentTime, setCurrentTime] = useState(new Date());
  const [activeSession, setActiveSession] = useState<any>(() => {
    try {
      const saved = sessionStorage.getItem("activeAttendanceSession");
      return saved ? JSON.parse(saved) : null;
    } catch (e) {
      return null;
    }
  });
  const { user } = useAuth();
  const [workingHrs, setWorkingHrs] = useState("--:--");
  const [historyLogs, setHistoryLogs] = useState<any[]>([]);
  const [visibleLogsCount, setVisibleLogsCount] = useState(10);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const tableRef = useRef<HTMLTableElement>(null);
  const [fetchingHistory, setFetchingHistory] = useState(true);
  const [loadingTempAssignments, setLoadingTempAssignments] = useState(true);
  const [tempAssignments, setTempAssignments] = useState<any[]>([]);
  const [locationLastUpdated, setLocationLastUpdated] = useState<string | null>(null);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [locationDistance, setLocationDistance] = useState<number | null>(null);
  const [locationCoords, setLocationCoords] = useState<{lat: number, lng: number} | null>(null);

  

  // Derived stats from historyLogs
  const [stats, setStats] = useState({
    totalHoursToday: "0",
    todayRest: "0 minutes",
    todayRestMinutes: 0,
    totalHoursWeek: "0",
    totalHoursMonth: "0",
    overtimeMonth: "0",
    productiveHours: "0",
    breakHours: "0 minutes",
  });
  const [selectedDate, setSelectedDate] = useState(() => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  });
  const selectedMonth = parseInt(selectedDate.split('-')[1]);
  const selectedYear = parseInt(selectedDate.split('-')[0]);

  const [statusFilter, setStatusFilter] = useState<"ALL" | "ON TIME" | "LATE" | "ABSENT" | "ON LEAVE">("ALL");
  const [viewMode, setViewMode] = useState<"day" | "month">("day");
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [isOnLeave, setIsOnLeave] = useState(false);
  const [attendanceStatus, setAttendanceStatus] = useState<any>({
    type: "NORMAL",
    name: null,
    attendanceRequired: true,
    clockInAllowed: true
  });

  // Location selection state
  
  // Outstation & Geolocation States
  const [branches, setBranches] = useState<any[]>([]);
  const [outstationPromptOpen, setOutstationPromptOpen] = useState(false);
  const [isOutstationAssigned, setIsOutstationAssigned] = useState(false);
  const [pendingLocation, setPendingLocation] = useState<{lat: number, lng: number, acc: number} | null>(null);
  const [outstationLocationLoading, setOutstationLocationLoading] = useState(false);

  // Company photo verification policy & modals
  const [verificationPolicy, setVerificationPolicy] = useState<{
    isSubsidiary: boolean;
    verification_rule: "geofence" | "geofence_photo" | "live_photo";
    photo_hr_approval_required?: boolean;
    company_name?: string;
    branch?: string;
  } | null>(null);
  const [cameraModalOpen, setCameraModalOpen] = useState(false);
  const [pendingPhotoPunch, setPendingPhotoPunch] = useState<{
    employeeId: string;
    attendanceType: string;
    branchName: string;
    lat?: number;
    lng?: number;
    acc?: number;
    dist?: number;
    isClockOut: boolean;
  } | null>(null);
  const [detailsModalId, setDetailsModalId] = useState<number | null>(null);

  useEffect(() => {
    const empId = user?.user_id || user?.id;
    if (!empId) return;
    fetch(`${API_BASE_URL}/api/attendance/verification-policy/${encodeURIComponent(empId)}`)
      .then((res) => res.json())
      .then((data) => {
        if (data?.success && data.policy) {
          setVerificationPolicy(data.policy);
        }
      })
      .catch(() => {});
  }, [user?.user_id, user?.id]);

  const fetchBranches = useCallback(() => {
    const compId = verificationPolicy?.company_id || (user as any)?.company_id || 1;
    const url = `${API_BASE_URL}/api/branches?company_id=${encodeURIComponent(compId)}`;
    fetch(url, {
      headers: {
        'X-Company-Id': String(compId),
      },
    })
      .then(res => res.json())
      .then(data => {
        if(data.success && data.branches) setBranches(data.branches);
      }).catch(console.error);
  }, [verificationPolicy?.company_id, (user as any)?.company_id]);

  useEffect(() => {
    fetchBranches();
    window.addEventListener('app:refresh', fetchBranches);
    window.addEventListener('rayhar_branches_updated', fetchBranches);
    return () => {
      window.removeEventListener('app:refresh', fetchBranches);
      window.removeEventListener('rayhar_branches_updated', fetchBranches);
    };
  }, [fetchBranches]);

  const branchMap = useMemo(() => {
    const map: Record<string, string> = { ...BRANCH_NAMES };
    branches.forEach((b: any) => {
      if (b.code) map[b.code] = b.name;
    });
    return map;
  }, [branches]);

  const haversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
              Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
              Math.sin(dLon/2) * Math.sin(dLon/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
    return R * c;
  };

  const [allowedLocations, setAllowedLocations] = useState<string[]>([]);
  const [selectedLocation, setSelectedLocation] = useState<string>("");
  const [attendanceMode, setAttendanceMode] = useState<"permanent" | "temporary" | "multi">("permanent");

  const activeTempAssignment = useMemo(() => {
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    const parseLocalDate = (dStr: string) => {
      if (!dStr) return new Date();
      const dateOnly = dStr.split('T')[0];
      const parts = dateOnly.split('-').map(Number);
      if (parts.length === 3) {
        return new Date(parts[0], parts[1] - 1, parts[2]);
      }
      const d = new Date(dStr);
      d.setHours(0, 0, 0, 0);
      return d;
    };

    const parseLocalEndDate = (dStr?: string) => {
      if (!dStr) return new Date(2099, 11, 31, 23, 59, 59);
      const dateOnly = dStr.split('T')[0];
      const parts = dateOnly.split('-').map(Number);
      if (parts.length === 3) {
        return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
      }
      const d = new Date(dStr);
      d.setHours(23, 59, 59, 999);
      return d;
    };

    return tempAssignments.find(a => {
      if (a.status !== 'Active') return false;
      const startDate = parseLocalDate(a.start_date);
      const endDate = parseLocalEndDate(a.end_date);
      return startDate <= now && endDate >= now;
    }) || null;
  }, [tempAssignments]);

  const isTemporaryAssignmentPeriod = Boolean(activeTempAssignment || attendanceMode === "temporary");

  const { toast } = useToast();

  useEffect(() => {
    if (activeSession && activeSession.clock_in_latitude && activeSession.clock_in_longitude) {
      const clockInTime = activeSession.clock_in ? new Date(activeSession.clock_in).getTime() : 0;
      const currentLocTime = locationLastUpdated ? new Date(locationLastUpdated).getTime() : 0;
      
      // If the active session's clock-in time is newer than our currently displayed location time,
      // or if we have no location data currently, update the location status box!
      if (!locationCoords || clockInTime > currentLocTime) {
        setLocationCoords({ 
          lat: Number(activeSession.clock_in_latitude), 
          lng: Number(activeSession.clock_in_longitude) 
        });
        
        if (activeSession.clock_in) {
          setLocationLastUpdated(activeSession.clock_in);
        }
        
        if (activeSession.clock_in_accuracy !== undefined && activeSession.clock_in_accuracy !== null) {
          setLocationAccuracy(Number(activeSession.clock_in_accuracy));
        }
        
        // Also compute initial distance if we have branch details
        const branchCode = activeSession.location || selectedLocation || user?.branch || 'HQ';
        const branchInfo = branches.find((b: any) => b.code === branchCode || b.name === branchCode);
        if (branchInfo && branchInfo.latitude && branchInfo.longitude) {
          const dist = haversineDistance(
            Number(activeSession.clock_in_latitude), 
            Number(activeSession.clock_in_longitude), 
            parseFloat(branchInfo.latitude), 
            parseFloat(branchInfo.longitude)
          );
          setLocationDistance(Math.round(dist));
        }
      }
    }
  }, [activeSession, locationCoords, locationLastUpdated, branches, selectedLocation, user?.branch]);

  // 1. Update time every second and calculate working hours
  useEffect(() => {
    const timer = setInterval(() => {
      const now = new Date();
      setCurrentTime(now);

      const isRejectedOrUnverifiedLog = (l: any) =>
        ["Rejected", "Expired", "Pending Verification"].includes(String(l?.verification_status || "")) ||
        ["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(l?.status || ""));

      if (activeSession && activeSession.clock_in && !["Rejected", "Expired"].includes(String(activeSession.verification_status || ""))) {
        if (String(activeSession.verification_status || "") === "Pending Verification") {
          setWorkingHrs("--:--");
          return;
        }
        let clockInStr = activeSession.clock_in;
        if (typeof clockInStr === "string") {
          clockInStr = clockInStr.replace(" ", "T");
          if (!clockInStr.endsWith("Z") && !clockInStr.includes("+") && (clockInStr.length < 19 || !clockInStr.substring(10).includes("-"))) {
            clockInStr += "Z";
          }
        }
        
        // Clamping to official shift start time (08:30 AM = 510 mins)
        const clockInDate = new Date(clockInStr);
        const clockInMyt = new Date(clockInDate.getTime() + 8 * 60 * 60 * 1000);
        const clockInMins = clockInMyt.getUTCHours() * 60 + clockInMyt.getUTCMinutes();
        const startMins = 8 * 60 + 30; // 08:30 AM default
        
        // Check if there are earlier sessions completed today in historyLogs
        const todayStr = now.toLocaleDateString('en-CA');
        const earlierSessions = historyLogs.filter(
          (l: any) =>
            (l.date === todayStr || (l.date && l.date.startsWith(todayStr))) &&
            l.attendance_id !== activeSession.attendance_id &&
            l.clock_in &&
            l.clock_out &&
            !isRejectedOrUnverifiedLog(l)
        );
        const isFirstSession = earlierSessions.length === 0;
        const effectiveInMins = isFirstSession ? Math.max(clockInMins, startMins) : clockInMins;

        const nowMyt = new Date(now.getTime() + 8 * 60 * 60 * 1000);
        const nowMins = nowMyt.getUTCHours() * 60 + nowMyt.getUTCMinutes();
        const liveActiveMins = Math.max(0, nowMins - effectiveInMins);

        // Sum earlier closed sessions today if any
        let earlierMins = 0;
        earlierSessions.forEach((s: any, sIdx: number) => {
          if (s.clock_in && s.clock_out) {
            earlierMins += calculateSessionWorkingMinutes(s.clock_in, s.clock_out, "08:30", sIdx === 0);
          }
        });

        const totalTodayMins = earlierMins + liveActiveMins;
        const diffHrs = Math.floor(totalTodayMins / 60);
        const diffMins = totalTodayMins % 60;
        setWorkingHrs(`${diffHrs.toString().padStart(2, '0')}:${diffMins.toString().padStart(2, '0')} hrs`);
      } else {
        // When not clocked in: check if employee already clocked out today
        const todayStr = now.toLocaleDateString('en-CA');
        const todaySessions = historyLogs.filter(
          (l: any) =>
            (l.date === todayStr || (l.date && l.date.startsWith(todayStr))) &&
            l.clock_in &&
            !isRejectedOrUnverifiedLog(l)
        );
        if (todaySessions.length > 0) {
          let todayMins = 0;
          todaySessions.forEach((s: any, sIdx: number) => {
            todayMins += calculateSessionWorkingMinutes(s.clock_in, s.clock_out, "08:30", sIdx === 0);
          });
          const diffHrs = Math.floor(todayMins / 60);
          const diffMins = todayMins % 60;
          setWorkingHrs(`${diffHrs.toString().padStart(2, '0')}:${diffMins.toString().padStart(2, '0')} hrs`);
        } else {
          setWorkingHrs("--:--");
        }
      }
    }, 1000);
    return () => clearInterval(timer);
  }, [activeSession, historyLogs]);

  // 2. Fetch status and history logs when user context changes or mounts
  useEffect(() => {
    if (user) {
      const userId = user.user_id || user.id;
      if (userId) {
        fetchStatus(userId);
        fetchHistoryLogs(userId, selectedMonth, selectedYear);
        fetchTempAssignments(userId);
        fetchAllowedLocations(userId);
      } else {
        setInitialFetch(false);
        setFetchingHistory(false);
        setLoadingTempAssignments(false);
      }
    } else {
      setInitialFetch(false);
      setFetchingHistory(false);
      setLoadingTempAssignments(false);
    }
  }, [user]);

  const fetchAllowedLocations = async (id: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/attendance/allowed-locations/${id}`);
      const data = await response.json();
      if (data.success) {
        setAllowedLocations(data.locations || []);
        setAttendanceMode(data.mode || "permanent");
        if (data.locations && data.locations.length > 0) {
          setSelectedLocation(data.locations[0]);
        }
      }
    } catch (err) {
      console.error("Failed to fetch allowed locations", err);
    }
  };

  // 3. Fetch attendance status (GET)
  const fetchStatus = useCallback(async (id: string) => {
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/attendance-status?empId=${id}`
      );
      const data = await response.json();

      setIsOnLeave(Boolean(data.isOnLeave));
      
      try {
        const outstationRes = await fetch(`${API_BASE_URL}/api/outstation?role=employee&user_id=${id}`);
        if (outstationRes.ok) {
            const resData = await outstationRes.json();
            const outstations = resData.assignments;
            const todayStr = new Date().toISOString().split('T')[0];
            const isReallyActive = Array.isArray(outstations) && outstations.some((o: any) => 
                o.start_date.substring(0,10) <= todayStr && (o.end_date ? o.end_date.substring(0,10) >= todayStr : true) && o.status !== "Cancelled"
            );
            setIsOutstationAssigned(isReallyActive);
        } else {
            setIsOutstationAssigned(!!data.isOutstation);
        }
      } catch (e) {
        setIsOutstationAssigned(!!data.isOutstation);
      }

      if (data.attendanceStatus) {
        setAttendanceStatus(data.attendanceStatus);
      } else {
        setAttendanceStatus({
          type: data.isOnLeave ? "APPROVED_LEAVE" : "NORMAL",
          name: data.isOnLeave ? "Approved Leave" : null,
          attendanceRequired: !data.isOnLeave,
          clockInAllowed: true
        });
      }

      const verifStatus = String(data.record?.verification_status || "");
      if (data.active && data.record && verifStatus !== "Rejected" && verifStatus !== "Expired") {
        setActiveSession(data.record);
        try {
          sessionStorage.setItem("activeAttendanceSession", JSON.stringify(data.record));
        } catch (e) {}
        const storedUser = JSON.parse(sessionStorage.getItem("user") || "{}");
        const clockInTime = formatAttendanceTime(data.record.clock_in);

        sessionStorage.setItem(
          "latestAttendanceUpdate",
          JSON.stringify({
            userId: String(id).trim(),
            name: storedUser?.full_name || "User",
            todayStatus: "Present",
            activityStatus: "Clocked In",
            time: clockInTime,
            timestamp: Date.now(),
          })
        );
        sessionStorage.setItem("dashboardRefresh", Date.now().toString());
      } else {
        setActiveSession(null);
        try {
          sessionStorage.removeItem("activeAttendanceSession");
        } catch (e) {}
      }
    } catch (err) {
      console.error("Fetch status error:", err);
    } finally {
      setInitialFetch(false);
    }
  }, []);

  // 3b. Fetch attendance logs history (GET)
  const fetchTempAssignments = useCallback(async (id: string) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/work-assignments/${id}`);
      const data = await response.json();
      if (data.success) {
        setTempAssignments(data.assignments);
      }
    } catch (err) {
      console.error("Error fetching temp assignments:", err);
    } finally {
      setLoadingTempAssignments(false);
    }
  }, []);

  const fetchHistoryLogs = useCallback(async (id: string, monthVal: number, yearVal: number, silent = false) => {
    if (!silent) setFetchingHistory(true);
    try {
      const response = await fetch(
        `${API_BASE_URL}/api/attendance/history?userId=${id}&month=${monthVal}&year=${yearVal}`
      );
      const data = await response.json();
      if (data.success && data.history) {
        let historyData = data.history;
        try {
          const leavesRes = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${encodeURIComponent(id)}`);
          const leavesData = await leavesRes.json();
          if (leavesData.success && leavesData.leaveRequests) {
            const approvedLeaves = leavesData.leaveRequests.filter((lr: any) => lr.status === "Approved");
            historyData = historyData.map((log: any) => {
              if (!log.date) return log;
              const logIso = String(log.date).slice(0, 10);
              const logDate = new Date(log.date);
              logDate.setHours(0, 0, 0, 0);
              const logTime = logDate.getTime();

              let matchedSession: "FULL" | "HALF_PM" | "HALF_AM" | null = null;
              for (const lr of approvedLeaves) {
                const sRaw = lr.tarikhMula || lr.start_date;
                const eRaw = lr.tarikhTamat || lr.end_date || sRaw;
                if (!sRaw) continue;
                const sd = new Date(sRaw);
                sd.setHours(0, 0, 0, 0);
                const ed = new Date(eRaw);
                ed.setHours(0, 0, 0, 0);
                if (logTime < sd.getTime() || logTime > ed.getTime()) continue;

                const sIso = String(sRaw).slice(0, 10);
                const eIso = String(eRaw).slice(0, 10) || sIso;
                const sess = String(lr.leave_session || "").trim().toUpperCase();
                const sSess = String(lr.start_session || "").trim().toUpperCase();
                const eSess = String(lr.end_session || "").trim().toUpperCase();

                let daySess: "FULL" | "HALF_PM" | "HALF_AM" = "FULL";
                if (sess === "HALF_PM") daySess = "HALF_PM";
                else if (sess === "HALF_AM") daySess = "HALF_AM";
                else if (sIso === eIso) {
                  if (sSess === "PM" || eSess === "PM") daySess = "HALF_PM";
                  else if (sSess === "AM" || eSess === "AM") daySess = "HALF_AM";
                } else {
                  if (logIso === sIso && (sSess === "PM" || sSess === "AM")) {
                    daySess = sSess === "PM" ? "HALF_PM" : "HALF_AM";
                  } else if (logIso === eIso && (eSess === "PM" || eSess === "AM")) {
                    daySess = eSess === "PM" ? "HALF_PM" : "HALF_AM";
                  }
                }

                if (!matchedSession) {
                  matchedSession = daySess;
                } else if (matchedSession !== daySess) {
                  matchedSession = "FULL";
                }
              }

              if (matchedSession === "FULL") {
                if (log.clock_in) {
                  return { ...log, is_on_leave: true };
                }
                return { ...log, status: "Approved Leave", is_on_leave: true };
              }
              if (matchedSession === "HALF_PM" || matchedSession === "HALF_AM") {
                const nextStatus =
                  !log.clock_in && log.status === "Absent"
                    ? matchedSession === "HALF_PM"
                      ? "Pending Attendance (Half Day PM)"
                      : "Pending Attendance (Half Day AM)"
                    : log.status;
                return {
                  ...log,
                  status: nextStatus,
                  half_day_leave_session: matchedSession,
                };
              }
              return log;
            });
          }
        } catch (err) {
          console.error("Error fetching leaves for history:", err);
        }
        setHistoryLogs(historyData);
      }
    } catch (err) {
      console.error("Error fetching personal attendance logs:", err);
    } finally {
      setFetchingHistory(false);
    }
  }, []);

  // 4. Auto-refresh status and history logs every 30 seconds
  useEffect(() => {
    const userId = user?.user_id || user?.id;
    if (userId) {
      const interval = setInterval(() => {
        fetchStatus(userId);
        fetchHistoryLogs(userId, selectedMonth, selectedYear, true);
      }, 30000);
      return () => clearInterval(interval);
    }
  }, [user?.user_id, user?.id, fetchStatus, fetchHistoryLogs, fetchTempAssignments, selectedMonth, selectedYear]);

  // 4b. Re-fetch history logs when filter changes
  useEffect(() => {
    const userId = user?.user_id || user?.id;
    if (userId) {
      fetchHistoryLogs(userId, selectedMonth, selectedYear);
    }
  }, [selectedMonth, selectedYear, user?.user_id, user?.id, fetchHistoryLogs]);

  // 4bb. Reset visible logs count when viewMode or selectedDate changes
  useEffect(() => {
    setVisibleLogsCount(10);
  }, [viewMode, selectedDate]);

  // 4c. Calculate stats from historyLogs
  useEffect(() => {
    let totalMonthMins = 0;
    let totalWeekMins = 0;
    let totalTodayMins = 0;
    
    // Use en-CA locale for YYYY-MM-DD format in LOCAL timezone (avoids UTC date shift for UTC+8 users)
    const today = new Date().toLocaleDateString('en-CA');

    // --- Company work-week schedule ---
    // Week 1 of month : Friday + Saturday are off  → work days Sun–Thu
    // Weeks 2, 3, 4  : Saturday only is off        → work days Sun–Fri + Sat… 
    //   Actually work week runs Saturday → Thursday (Fri always off).
    //   Week 1 additionally has Saturday off, so Week 1 = Sunday → Thursday.
    //
    // Find the most recent Saturday to use as the tentative week start.
    const weekStart = new Date();
    weekStart.setHours(0, 0, 0, 0);
    const dayOfWeek = weekStart.getDay(); // 0=Sun, 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri, 6=Sat
    // Days to go back to reach Saturday:
    //   Sat(6)→0, Sun(0)→1, Mon(1)→2, Tue(2)→3, Wed(3)→4, Thu(4)→5, Fri(5)→6
    const daysSinceSat = dayOfWeek === 6 ? 0 : dayOfWeek + 1;
    weekStart.setDate(weekStart.getDate() - daysSinceSat);

    // Check if this Saturday is in Week 1 of its month (days 1–7).
    // In Week 1, Saturday is ALSO off → shift weekStart to Sunday instead.
    const satDayOfMonth = weekStart.getDate();
    const isWeek1 = satDayOfMonth <= 7;
    if (isWeek1) {
      // Saturday is off in Week 1 — week starts on Sunday
      weekStart.setDate(weekStart.getDate() + 1);
    }
    // Note: Friday is always off (no attendance records will exist for Fridays).
    
    const weekStartStr = weekStart.toLocaleDateString('en-CA');

    historyLogs.forEach(log => {
      if (
        ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || "")) ||
        ["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(log.status || ""))
      ) {
        return;
      }
      const dur = log.duration || log.working_hours;
      if (dur && dur !== '--' && dur !== '--:--') {
        const parts = dur.match(/(\d+)\s*[hH]\s*(\d+)\s*[mM]/);
        let mins = 0;
        if (parts) {
          mins = parseInt(parts[1], 10) * 60 + parseInt(parts[2], 10);
        } else {
          const hParts = dur.match(/(\d+)\s*[hH]/);
          if (hParts) mins = parseInt(hParts[1], 10) * 60;
        }
        
        totalMonthMins += mins;
        
        const logDateStr = log.date ? log.date.split('T')[0] : "";

        if (logDateStr === today || (log.date && log.date.startsWith(today))) {
          totalTodayMins += mins;
        }
        // This week: from most recent Saturday (or Sunday in Week 1) up to today
        if (logDateStr >= weekStartStr) {
          totalWeekMins += mins;
        }
      }
    });

    const formatMins = (totalMins: number) => {
      if (isNaN(totalMins) || totalMins < 0) return "00:00";
      const safe = Math.round(totalMins);
      const h = Math.floor(safe / 60);
      const m = safe % 60;
      return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}`;
    };

    // Break Hours = sum of measured daily Rest across the month (Clock Out -> next Clock In)
    const { totalBreakMins, todayRestMins } = calculateMonthlyBreakMinutes(historyLogs, activeSession, today);
    const productiveMins = Math.max(0, totalMonthMins - totalBreakMins);

    setStats({
      totalHoursToday: formatMins(totalTodayMins),
      todayRest: formatRestDuration(todayRestMins),
      todayRestMinutes: todayRestMins,
      totalHoursWeek: formatMins(totalWeekMins),
      totalHoursMonth: formatMins(totalMonthMins),
      overtimeMonth: "00:00", // OT not functional yet
      productiveHours: formatMins(productiveMins),
      breakHours: formatRestDuration(totalBreakMins)
    });
  }, [historyLogs, activeSession]);

  // 4c. Establish SSE stream for real-time updates
  useEffect(() => {
    const userId = user?.user_id || user?.id;
    if (!userId) return;

    const streamUrl = `${API_BASE_URL}/api/presence/stream`;
    console.log("🔌 Connecting Attendance to Presence Stream:", streamUrl);
    const eventSource = new EventSource(streamUrl);

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        console.log("📡 Live attendance update received in dashboard:", data);
        if (data.userId === String(userId).trim() || data.type === 'refresh') {
          fetchStatus(userId);
          fetchHistoryLogs(userId, selectedMonth, selectedYear, true);
        }
      } catch (err) {
        console.error("Error parsing stream message in attendance:", err);
        fetchStatus(userId);
        fetchHistoryLogs(userId, selectedMonth, selectedYear, true);
      }
    };

    eventSource.onerror = (err) => {
      console.error("Attendance stream connection error:", err);
    };

    return () => {
      eventSource.close();
    };
  }, [user?.user_id, user?.id, fetchStatus, fetchHistoryLogs, selectedMonth, selectedYear]);

  // Group attendance logs by date (1 date = 1 row) with chronological multi-session support for Exports (CSV, Excel, PDF)
  const getGroupedExportData = () => {
    const periodLogs = viewMode === "day"
      ? historyLogs.filter(log => String(log.date || '').slice(0, 10) === String(selectedDate || '').slice(0, 10))
      : historyLogs;

    const groupedMap = new Map<string, any>();

    const formatSessionExportTime = (timeVal: any, isoVal: any): string | null => {
      if (timeVal && timeVal !== "--" && timeVal !== "--:--" && timeVal !== "-" && timeVal !== "N/A") {
        return String(timeVal).trim().replace(/^0(\d:)/, "$1");
      }
      if (isoVal) {
        const formatted = formatAttendanceTime(isoVal);
        if (formatted && formatted !== "--:--") {
          return formatted.replace(/^0(\d:)/, "$1");
        }
      }
      return null;
    };

    const addSessionToList = (list: any[], raw: any) => {
      if (!raw) return;
      const cIn = raw.clock_in || null;
      const cOut = raw.clock_out || null;
      const tIn = formatSessionExportTime(raw.time_in, cIn);
      const tOut = formatSessionExportTime(raw.time_out, cOut);
      if (!cIn && !tIn) return;

      const isDuplicate = list.some(
        (existing) =>
          (cIn && existing.clock_in === cIn) ||
          (!cIn && existing.time_in === tIn && existing.time_out === tOut)
      );
      if (!isDuplicate) {
        list.push({
          clock_in: cIn,
          clock_out: cOut,
          time_in: tIn,
          time_out: tOut,
          location: raw.location || raw.clock_in_location || null,
          distance_meters: raw.distance_meters ?? null,
          latitude: raw.latitude ?? raw.clock_in_latitude ?? null,
          longitude: raw.longitude ?? raw.clock_in_longitude ?? null,
        });
      }
    };

    periodLogs.forEach((r: any) => {
      const recDate = String(r.date || (r.clock_in ? r.clock_in : "")).slice(0, 10);
      if (!recDate) return;

      if (!groupedMap.has(recDate)) {
        const sessions: any[] = [];
        if (Array.isArray(r.sessions) && r.sessions.length > 0) {
          r.sessions.forEach((s: any) => addSessionToList(sessions, s));
        } else {
          addSessionToList(sessions, r);
        }

        groupedMap.set(recDate, {
          ...r,
          date: recDate,
          is_subsequent: false,
          is_first_clock_in: true,
          sessions,
        });
      } else {
        const existing = groupedMap.get(recDate);
        if (Array.isArray(r.sessions) && r.sessions.length > 0) {
          r.sessions.forEach((s: any) => addSessionToList(existing.sessions, s));
        } else {
          addSessionToList(existing.sessions, r);
        }

        const rIsLate =
          Boolean(r.is_late) ||
          String(r.status || "").toUpperCase().includes("LATE") ||
          (r.late && !["00:00", "--", "00h 00m", "0 Min", "—"].includes(String(r.late)));

        if (rIsLate) {
          existing.is_late = 1;
          if (existing.status === "Present" || existing.status === "Present (On Time)" || existing.status === "ON TIME") {
            existing.status = "Present (Late)";
          }
          if (r.late && !["00:00", "--", "00h 00m", "0 Min", "—"].includes(String(r.late))) {
            existing.late = r.late;
          }
        }

        if (existing.status === "Absent" && r.status && r.status !== "Absent") {
          existing.status = r.status;
        }
      }
    });

    const groupedList = Array.from(groupedMap.values()).map((item: any) => {
      if (Array.isArray(item.sessions) && item.sessions.length > 0) {
        item.sessions.sort((a: any, b: any) => {
          const tA = a.clock_in ? new Date(a.clock_in).getTime() : NaN;
          const tB = b.clock_in ? new Date(b.clock_in).getTime() : NaN;
          if (!isNaN(tA) && !isNaN(tB)) return tA - tB;
          const mA = parseTimeToMinutes(a.clock_in || a.time_in) ?? 0;
          const mB = parseTimeToMinutes(b.clock_in || b.time_in) ?? 0;
          return mA - mB;
        });
        const first = item.sessions[0];
        const last = item.sessions[item.sessions.length - 1];
        item.clock_in = first.clock_in;
        item.time_in = first.time_in;
        item.clock_out = last.clock_out;
        item.time_out = last.time_out;
      }

      item.is_subsequent = false;
      item.is_first_clock_in = true;
      item.late_display = calculateLateWorkingHour(item, "08:30");
      item.rest_display = calculateTotalRestMinutes(item);
      item.working_hours_display = calculateTotalWorkingHoursFormatted(item, "08:30");
      return item;
    });

    const filteredGrouped = groupedList.filter((log: any) => {
      if (statusFilter === "ALL") return true;
      const isLate =
        Boolean(log.is_late) ||
        String(log.status).toUpperCase().includes("LATE") ||
        (log.status === "Present" && log.late_display && !["00:00", "--", "00h 00m", "0 Min", "—"].includes(log.late_display));
      if (statusFilter === "LATE") return isLate;
      if (statusFilter === "ON TIME") {
        return ["Present", "ON TIME", "Present (On Time)"].includes(log.status) && !isLate;
      }
      if (statusFilter === "ABSENT") return log.status === "Absent";
      if (statusFilter === "ON LEAVE") {
        return ["Leave", "On Leave", "Approved Leave", "Company Leave"].includes(log.status);
      }
      return log.status === statusFilter;
    });

    const maxSessions = Math.max(
      2,
      ...filteredGrouped.map((r: any) => (Array.isArray(r.sessions) ? r.sessions.length : 0))
    );
    const sessionIndices = Array.from({ length: maxSessions }, (_, idx) => idx);

    return { groupedLogs: filteredGrouped, maxSessions, sessionIndices };
  };

  // Export PDF Handler
  const handleExportPDF = () => {
    const { groupedLogs: targetLogs, maxSessions, sessionIndices } = getGroupedExportData();

    if (targetLogs.length === 0) {
      toast({
        title: "Export Failed",
        description: "No attendance logs found to export.",
        variant: "destructive"
      });
      return;
    }

    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      toast({
        title: "Export Failed",
        description: "Could not open print window. Please allow popups.",
        variant: "destructive"
      });
      return;
    }

    const branchNames: Record<string, string> = {
      "HQ": "Rayhar HQ",
      "KMM": "Kemaman",
      "TGG": "Kuala Terengganu",
      "CNH": "Cheneh",
      "KBG": "Kuala Berang",
      "DGN": "Dungun",
      "JTH": "Jertih",
      "KBR": "Kota Baru",
      "RMP": "Rompin",
      "MZM": "Muadzam Shah",
      "SHA": "Shah Alam",
      "BBB": "Bandar Baru Bangi",
      "KUL": "Kuala Lumpur",
      "IPH": "Ipoh",
      "MJG": "Manjung",
      "MLK": "Melaka",
      "KKS": "Kuala Kangsar",
      "TWU": "Tawau",
      "SNS": "Seremban",
      "AOR": "Alor Setar",
      "BTM": "Bertam",
      "BTP": "Batu Pahat",
      "JB": "Johor Bharu"
    };
    const userBranchCode = user?.branch || 'N/A';
    const fullBranchName = branchNames[userBranchCode] || userBranchCode;

    const sessionThs = sessionIndices
      .map((idx) => `<th>Clock In ${idx + 1}</th><th>Clock Out ${idx + 1}</th>`)
      .join("");

    const logsHtml = targetLogs.map(log => {
      const rawDate = String(log.date || "").slice(0, 10);
      const dateParts = rawDate.split("-");
      const dateStr =
        dateParts.length === 3
          ? `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`
          : rawDate;
      const isLate =
        Boolean(log.is_late) ||
        String(log.status).toUpperCase().includes("LATE") ||
        log.status === "Present (Late)" ||
        (log.status === "Present" && log.late_display && !["00:00", "--", "00h 00m", "0 Min", "—"].includes(log.late_display));
      let statusClass = (log.status || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      let displayStatus = log.status || '--';
      if (isLate) {
        statusClass = 'late';
        displayStatus = 'LATE';
      } else if (["Leave", "Approved Leave", "On Leave"].includes(log.status)) {
        statusClass = 'leave';
        displayStatus = 'ON LEAVE';
      } else if (log.status === "Company Leave") {
        statusClass = 'companyleave';
      } else if (log.status === "Rest Day") {
        statusClass = 'weekend';
      } else if (log.status === "Outstation") {
        statusClass = 'holiday';
      } else if (log.status === "Missing Clock-Out") {
        statusClass = 'leave';
      }

      const sessions: any[] = Array.isArray(log.sessions) ? log.sessions : [];
      const sessionTds = sessionIndices
        .map((idx) => {
          const s = sessions[idx];
          if (s && (s.clock_in || s.time_in)) {
            return `<td>${s.time_in || "N/A"}</td><td>${s.time_out || "N/A"}</td>`;
          }
          const emptyVal = idx === 0 && sessions.length === 0 ? "N/A" : "-";
          return `<td>${emptyVal}</td><td>${emptyVal}</td>`;
        })
        .join("");

      const lateText = log.late_display || calculateLateWorkingHour(log, "08:30");
      const restText = log.rest_display || calculateTotalRestMinutes(log);
      const workingHrsText =
        log.working_hours_display && log.working_hours_display !== "--"
          ? log.working_hours_display
          : log.duration || log.working_hours || "--";

      return `
        <tr>
          <td>${dateStr}</td>
          ${sessionTds}
          <td className="text-sm text-foreground"><span class="badge badge-${statusClass}">${displayStatus}</span></td>
          <td style="${lateText === "0 Min" ? "color: #008000; font-weight: 600;" : ""}">${lateText}</td>
          <td>${restText}</td>
          <td class="duration">${workingHrsText}</td>
        </tr>
      `;
    }).join("");

    const periodName = viewMode === "day"
      ? new Date(selectedDate).toLocaleDateString(undefined, { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
      : new Date(selectedYear, selectedMonth - 1).toLocaleString('default', { month: 'long', year: 'numeric' });

    const periodFileStr = (() => {
      if (viewMode === "day") {
        const raw = String(selectedDate || "").slice(0, 10);
        const parts = raw.split("-");
        return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : raw;
      }
      const monthName = new Date(selectedYear, selectedMonth - 1).toLocaleString("en-US", { month: "long" });
      return `${monthName}_${selectedYear}`;
    })();

    const reportFileName = `Rayhar_Attendance_Report_${periodFileStr}`;
    const totalCols = 5 + maxSessions * 2;

    writePrintDocument(printWindow, `
      <html>
        <head>
          <title>${reportFileName}</title>
          <style>
            * { box-sizing: border-box; }
            html, body { margin: 0; padding: 0; font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; color: #000000; background: #ffffff; }
            body { padding: 36px 40px; }
            h1 { color: #942392; margin-bottom: 5px; font-size: 24px; font-weight: 800; }
            h2 { color: #000000; font-size: 14px; margin-top: 0; font-weight: 700; margin-bottom: 30px; text-transform: uppercase; letter-spacing: 1px; }
            .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; margin-bottom: 40px; padding: 20px; background: #f8fafc; border-radius: 12px; border: 1px solid #e2e8f0; }
            .meta-item { font-size: 13px; color: #000000; }
            .meta-item strong { color: #000000; }
            table { width: 100%; border-collapse: collapse; margin-top: 20px; }
            th { background: #f8fafc; color: #000000; text-align: left; padding: 10px 12px; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.5px; border-bottom: 2px solid #cbd5e1; }
            td { padding: 10px 12px; border-bottom: 1px solid #e2e8f0; font-size: 12px; color: #000000; vertical-align: middle; }
            tr:nth-child(even) td { background: #f8fafc; }
            .badge { display: inline-flex; align-items: center; justify-content: center; height: 22px; padding: 0 10px; border-radius: 9999px; font-size: 10px; font-weight: 800; line-height: 1; letter-spacing: 0.5px; text-transform: uppercase; white-space: nowrap; vertical-align: middle; }
            .badge-present { background: #f3e8ff; color: #942392; border: 1px solid #e9d5ff; }
            .badge-late { background: #fefce8; color: #a16207; border: 1px solid #fde68a; }
            .badge-absent { background: #fee2e2; color: #991b1b; border: 1px solid #fecaca; }
            .badge-leave { background: #fef3c7; color: #92400e; border: 1px solid #fde68a; }
            .badge-companyleave { background: #eae5ff; color: #581c87; border: 1px solid #d8b4fe; }
            .badge-holiday { background: #dbeafe; color: #1d4ed8; border: 1px solid #bfdbfe; }
            .badge-weekend { background: #f1f5f9; color: #475569; border: 1px solid #e2e8f0; }
            .duration { font-family: monospace; font-weight: 600; }
            @media print {
              body { padding: 0; }
              button { display: none; }
              th { color: #000000 !important; border-bottom: 2px solid #cbd5e1 !important; }
            }
          </style>
        </head>
        <body>
          <div style="display: flex; justify-content: space-between; align-items: flex-start;">
            <div>
              <h1 style="margin: 0; font-size: 28px; letter-spacing: -0.5px;">RAYHAR GROUP</h1>
              <h2 style="margin: 2px 0 24px 0; font-size: 13px; font-weight: 700; color: #000000;">Staff Attendance Report</h2>
            </div>
            <button id="export-pdf-btn" style="background: #942392; color: white; border: none; padding: 10px 20px; font-weight: 800; border-radius: 8px; cursor: pointer; font-size: 12px; transition: background 0.2s;">EXPORT PDF</button>
          </div>
          
          <div class="meta-grid">
            <div class="meta-item"><strong>Employee Name:</strong> ${user?.full_name || 'N/A'}</div>
            <div class="meta-item"><strong>Employee ID:</strong> ${user?.user_id || 'N/A'}</div>
            <div class="meta-item"><strong>Branch:</strong> ${fullBranchName}</div>
            <div class="meta-item"><strong>Report Period:</strong> ${periodName}</div>
          </div>

          <table>
            <thead>
               <tr>
                 <th>Date</th>
                 ${sessionThs}
                 <th>Status</th>
                 <th>Late</th>
                 <th>Rest</th>
                 <th>Working Hours</th>
               </tr>
            </thead>
            <tbody>
              ${logsHtml || `<tr><td colspan="${totalCols}" style="text-align: center;">No attendance logs found for this period.</td></tr>`}
            </tbody>
          </table>
        </body>
      </html>
    `, { autoPrint: false });

    const exportBtn = printWindow.document.getElementById("export-pdf-btn") as HTMLButtonElement | null;
    if (exportBtn) {
      exportBtn.addEventListener("click", async () => {
        try {
          exportBtn.style.visibility = "hidden";
          printWindow.scrollTo(0, 0);
          const docBody = printWindow.document.body;
          const bodyRect = docBody.getBoundingClientRect();
          const targetWidth = Math.ceil(bodyRect.width || docBody.scrollWidth || 1000);
          const canvas = await html2canvas(docBody, {
            scale: 2,
            useCORS: true,
            backgroundColor: "#ffffff",
            x: 0,
            y: 0,
            scrollX: 0,
            scrollY: 0,
            width: targetWidth,
            windowWidth: targetWidth,
          });

          // Fix html2canvas baseline shift inside .badge pills by redrawing each pill natively on the 2D canvas
          const mainCtx = canvas.getContext("2d");
          if (mainCtx) {
            const scaleX = canvas.width / (bodyRect.width || targetWidth || 1);
            const scaleY = canvas.height / (bodyRect.height || 1);
            const badges = Array.from(printWindow.document.querySelectorAll(".badge")) as HTMLElement[];
            badges.forEach((badgeEl) => {
              const r = badgeEl.getBoundingClientRect();
              const x = (r.left - bodyRect.left) * scaleX;
              const y = (r.top - bodyRect.top) * scaleY;
              const w = r.width * scaleX;
              const h = r.height * scaleY;

              const tdEl = badgeEl.closest("td");
              const trEl = badgeEl.closest("tr");
              const tdBg = tdEl ? printWindow.getComputedStyle(tdEl).backgroundColor : "";
              const trBg = trEl ? printWindow.getComputedStyle(trEl).backgroundColor : "";
              const cellBg =
                tdBg && tdBg !== "rgba(0, 0, 0, 0)" && tdBg !== "transparent"
                  ? tdBg
                  : trBg && trBg !== "rgba(0, 0, 0, 0)" && trBg !== "transparent"
                  ? trBg
                  : "#ffffff";

              const cs = printWindow.getComputedStyle(badgeEl);
              const pillBg = cs.backgroundColor || "#f1f5f9";
              const pillColor = cs.color || "#000000";
              const pillBorderColor = cs.borderColor;
              const pillBorderWidth = parseFloat(cs.borderTopWidth || "0");

              mainCtx.save();
              mainCtx.fillStyle = cellBg;
              mainCtx.fillRect(x - 2, y - 2, w + 4, h + 4);

              const radius = h / 2;
              mainCtx.beginPath();
              mainCtx.roundRect(x, y, w, h, radius);
              mainCtx.fillStyle = pillBg;
              mainCtx.fill();

              if (pillBorderWidth > 0 && pillBorderColor && pillBorderColor !== "rgba(0, 0, 0, 0)") {
                mainCtx.strokeStyle = pillBorderColor;
                mainCtx.lineWidth = pillBorderWidth * scaleX;
                mainCtx.stroke();
              }

              const fontSizePx = parseFloat(cs.fontSize || "10") * scaleY;
              mainCtx.fillStyle = pillColor;
              mainCtx.font = `800 ${fontSizePx}px 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif`;
              mainCtx.textAlign = "center";
              mainCtx.textBaseline = "middle";
              const text = (badgeEl.textContent || "").trim().toUpperCase();
              mainCtx.fillText(text, x + w / 2, y + h / 2 + 0.5);
              mainCtx.restore();
            });
          }

          const pdf = new jsPDF(maxSessions > 2 ? "l" : "p", "mm", "a4");
          const pdfWidth = pdf.internal.pageSize.getWidth();
          const pdfHeight = pdf.internal.pageSize.getHeight();
          const pxPerMm = canvas.width / pdfWidth;
          const pageHeightPx = Math.floor(pdfHeight * pxPerMm);

          if (canvas.height <= pageHeightPx) {
            pdf.addImage(canvas.toDataURL("image/png"), "PNG", 0, 0, pdfWidth, canvas.height / pxPerMm);
          } else {
            const domScale = canvas.width / (bodyRect.width || targetWidth || 1);
            const rowBottoms = Array.from(printWindow.document.querySelectorAll("tbody tr")).map((tr) => {
              const r = tr.getBoundingClientRect();
              return Math.round((r.bottom - bodyRect.top) * domScale);
            });

            const marginMm = 12;
            const marginPx = Math.floor(marginMm * pxPerMm);
            let currentY = 0;
            let pageIndex = 0;

            while (currentY < canvas.height) {
              const topOffsetMm = pageIndex === 0 ? 0 : marginMm;
              const usableHeightPx = pageIndex === 0 ? pageHeightPx - marginPx : pageHeightPx - marginPx * 2;
              let nextY = currentY + usableHeightPx;

              if (nextY < canvas.height) {
                const fittingRows = rowBottoms.filter((b) => b > currentY && b <= nextY);
                if (fittingRows.length > 0) {
                  nextY = fittingRows[fittingRows.length - 1];
                }
              } else {
                nextY = canvas.height;
              }

              const sliceHeight = Math.max(1, nextY - currentY);
              const pageCanvas = printWindow.document.createElement("canvas");
              pageCanvas.width = canvas.width;
              pageCanvas.height = sliceHeight;
              const ctx = pageCanvas.getContext("2d");
              if (ctx) {
                ctx.fillStyle = "#ffffff";
                ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
                ctx.drawImage(canvas, 0, currentY, canvas.width, sliceHeight, 0, 0, canvas.width, sliceHeight);
                if (pageIndex > 0) pdf.addPage();
                pdf.addImage(pageCanvas.toDataURL("image/png"), "PNG", 0, topOffsetMm, pdfWidth, sliceHeight / pxPerMm);
              }

              currentY = nextY;
              pageIndex++;
            }
          }

          const pdfBlob = pdf.output("blob");
          const blobUrl = URL.createObjectURL(pdfBlob);
          const downloadLink = printWindow.document.createElement("a");
          downloadLink.href = blobUrl;
          downloadLink.download = `${reportFileName}.pdf`;
          printWindow.document.body.appendChild(downloadLink);
          downloadLink.click();
          printWindow.document.body.removeChild(downloadLink);
          setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);
        } catch (err) {
          console.error("Failed to generate PDF:", err);
          printWindow.print();
        } finally {
          exportBtn.style.visibility = "visible";
        }
      });
    }
  };

  // Export CSV Handler
  const handleExportCSV = () => {
    const { groupedLogs: targetLogs, sessionIndices } = getGroupedExportData();

    if (targetLogs.length === 0) {
      toast({
        title: "Export Failed",
        description: "No attendance logs found to export.",
        variant: "destructive"
      });
      return;
    }

    const sessionHeaders = sessionIndices.flatMap((idx) => [
      `Clock In ${idx + 1}`,
      `Clock Out ${idx + 1}`,
    ]);

    const headers = ["Date", ...sessionHeaders, "Status", "Late", "Rest", "Working Hours"];
    const rows = targetLogs.map(log => {
      const rawDate = String(log.date || "").slice(0, 10);
      const dateParts = rawDate.split("-");
      const dateStr =
        dateParts.length === 3
          ? `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`
          : rawDate;

      const sessions: any[] = Array.isArray(log.sessions) ? log.sessions : [];
      const sessionCells = sessionIndices.flatMap((idx) => {
        const s = sessions[idx];
        if (s && (s.clock_in || s.time_in)) {
          const tIn = s.time_in || "N/A";
          const tOut = s.time_out || "N/A";
          return [`"${tIn.replace(/"/g, '""')}"`, `"${tOut.replace(/"/g, '""')}"`];
        }
        const emptyVal = idx === 0 && sessions.length === 0 ? "N/A" : "-";
        return [`"${emptyVal}"`, `"${emptyVal}"`];
      });

      const lateText = log.late_display || calculateLateWorkingHour(log, "08:30");
      const restText = log.rest_display || calculateTotalRestMinutes(log);
      const workingHrsText =
        log.working_hours_display && log.working_hours_display !== "--"
          ? log.working_hours_display
          : log.duration || log.working_hours || "--";

      // Escape CSV values
      return [
        `"${dateStr.replace(/"/g, '""')}"`,
        ...sessionCells,
        `"${(log.status || '').replace(/"/g, '""')}"`,
        `"${lateText.replace(/"/g, '""')}"`,
        `"${restText.replace(/"/g, '""')}"`,
        `"${workingHrsText.replace(/"/g, '""')}"`
      ];
    });

    const csvContent = "\ufeff" + [
      headers.join(","),
      ...rows.map(row => row.join(","))
    ].join("\n");

    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    
    const periodFileStr = (() => {
      if (viewMode === "day") {
        const raw = String(selectedDate || "").slice(0, 10);
        const parts = raw.split("-");
        return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : raw;
      }
      const monthName = new Date(selectedYear, selectedMonth - 1).toLocaleString("en-US", { month: "long" });
      return `${monthName}_${selectedYear}`;
    })();

    link.setAttribute("href", url);
    link.setAttribute("download", `Rayhar_Attendance_Report_${periodFileStr}.csv`);
    link.style.visibility = 'hidden';
    link.click();

    toast({
      title: "Export Successful",
      description: `CSV Report for ${periodFileStr} has been downloaded.`,
    });
  };

  // Export Excel Handler
  const handleExportExcel = () => {
    const { groupedLogs: targetLogs, sessionIndices } = getGroupedExportData();

    if (targetLogs.length === 0) {
      toast({
        title: "Export Failed",
        description: "No attendance logs found to export.",
        variant: "destructive"
      });
      return;
    }

    const sessionHeaders = sessionIndices.flatMap((idx) => [
      `Clock In ${idx + 1}`,
      `Clock Out ${idx + 1}`,
    ]);

    const headers = ["Date", ...sessionHeaders, "Status", "Late", "Rest", "Working Hours"];
    const rows = targetLogs.map(log => {
      const rawDate = String(log.date || "").slice(0, 10);
      const dateParts = rawDate.split("-");
      const dateStr =
        dateParts.length === 3
          ? `${dateParts[2]}-${dateParts[1]}-${dateParts[0]}`
          : rawDate;

      const sessions: any[] = Array.isArray(log.sessions) ? log.sessions : [];
      const sessionCells = sessionIndices.flatMap((idx) => {
        const s = sessions[idx];
        if (s && (s.clock_in || s.time_in)) {
          const tIn = s.time_in || "N/A";
          const tOut = s.time_out || "N/A";
          return [tIn, tOut];
        }
        const emptyVal = idx === 0 && sessions.length === 0 ? "N/A" : "-";
        return [emptyVal, emptyVal];
      });

      const lateText = log.late_display || calculateLateWorkingHour(log, "08:30");
      const restText = log.rest_display || calculateTotalRestMinutes(log);
      const workingHrsText =
        log.working_hours_display && log.working_hours_display !== "--"
          ? log.working_hours_display
          : log.duration || log.working_hours || "--";

      return [
        dateStr,
        ...sessionCells,
        log.status || '',
        lateText,
        restText,
        workingHrsText
      ];
    });

    const periodFileStr = (() => {
      if (viewMode === "day") {
        const raw = String(selectedDate || "").slice(0, 10);
        const parts = raw.split("-");
        return parts.length === 3 ? `${parts[2]}-${parts[1]}-${parts[0]}` : raw;
      }
      const monthName = new Date(selectedYear, selectedMonth - 1).toLocaleString("en-US", { month: "long" });
      return `${monthName}_${selectedYear}`;
    })();

    const filename = `Rayhar_Attendance_Report_${periodFileStr}.xlsx`;
    const sheetName = `Attendance_${periodFileStr}`;
    downloadXlsxFile(filename, sheetName, headers, rows);

    toast({
      title: "Export Successful",
      description: `Excel Report for ${periodFileStr} has been downloaded.`,
    });
  };

  // 5. THE CORE ACTION: Clock In / Clock Out
  const performClockInOrOut = async (
    employeeId: string,
    attendance_type: string,
    lat?: number,
    lng?: number,
    acc?: number,
    dist?: number,
    photoDataUrl?: string,
    deviceInfo?: string
  ) => {
    setLoading(true);
    try {
      const isClockOut = !!activeSession;
      const endpoint = isClockOut ? "/api/clock-out" : "/api/attendance";

      const payload: any = { user_id: String(employeeId).trim() };
      if (!isClockOut) {
        payload.location = selectedLocation;
        payload.attendance_type = attendance_type;
        if (lat !== undefined) payload.latitude = lat;
        if (lng !== undefined) payload.longitude = lng;
        if (acc !== undefined) payload.accuracy = acc;
        if (dist !== undefined) payload.distance = dist;
      } else {
        if (lat !== undefined) payload.latitude = lat;
        if (lng !== undefined) payload.longitude = lng;
        if (acc !== undefined) payload.accuracy = acc;
        if (dist !== undefined) payload.distance = dist;
      }
      if (photoDataUrl) payload.photo_data = photoDataUrl;
      if (deviceInfo) payload.device_info = deviceInfo;

      const response = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const result = await response.json();

      if (result.success) {
        setCameraModalOpen(false);
        setPendingPhotoPunch(null);
        const isPendingVerif = result.record?.verification_status === "Pending Verification";
        const eventTime = formatAttendanceTime(
          isClockOut ? result.record?.clock_out : result.record?.clock_in
        );
        const dashboardUpdate = {
          userId: String(employeeId).trim(),
          name: user?.full_name || "User",
          todayStatus: isPendingVerif
            ? "Pending Verification"
            : isClockOut
            ? (result.isOnOutstation ? "Clocked Out (Outstation)" : "Clocked Out")
            : (result.isOnOutstation ? "Clocked In (Outstation)" : "Present"),
          activityStatus: isClockOut ? "Clocked Out" : (result.isOnOutstation ? "Clocked In (Outstation)" : "Clocked In"),
          time: eventTime,
          timestamp: Date.now(),
        };

        sessionStorage.setItem("latestAttendanceUpdate", JSON.stringify(dashboardUpdate));
        sessionStorage.setItem("dashboardRefresh", Date.now().toString());
        window.dispatchEvent(new CustomEvent("attendanceUpdated", { detail: dashboardUpdate }));

        toast({
          title: isPendingVerif
            ? (isClockOut ? "Clock-Out Submitted for Verification" : "Clock-In Submitted for Verification")
            : (isClockOut ? "Successfully Clocked Out" : "Successfully Clocked In"),
          description: isPendingVerif
            ? "Photo proof received. Status is Pending Verification until HR approves."
            : isClockOut
            ? `Goodbye! Session ended at ${new Date().toLocaleTimeString()}`
            : `Welcome! Session started at ${new Date().toLocaleTimeString()}`,
        });

        // Immediately update activeSession from the response (don't wait for fetchStatus)
        if (isClockOut) {
          setActiveSession(null);
          try {
            sessionStorage.removeItem("activeAttendanceSession");
          } catch (e) {}
        } else if (result.record) {
          setActiveSession(result.record);
          try {
            sessionStorage.setItem("activeAttendanceSession", JSON.stringify(result.record));
          } catch (e) {}
        }

        await fetchStatus(employeeId);
        await fetchHistoryLogs(employeeId, selectedMonth, selectedYear);
      } else {
        throw new Error(result.error || result.message || "Action failed");
      }
    } catch (err: any) {
      console.error("Attendance Error Detail:", err);
      toast({
        title: err.message.includes("Company Leave")
          ? "Clock-In Restricted"
          : err.message.toLowerCase().includes("outside")
          ? "Outside Branch Radius"
          : err.message.toLowerCase().includes("photo")
          ? "Photo Verification Failed"
          : "Attendance Error",
        description: err.message || "Constraint violation. Check if your ID exists in the system.",
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  };

  const handleAttendanceAction = async () => {
    const employeeId = user?.user_id || user?.id;
    if (!employeeId) {
      toast({ title: "Auth Error", description: "User ID is missing. Please log out and back in.", variant: "destructive" });
      return;
    }

    if (!navigator.geolocation) {
      toast({ title: "Geolocation Error", description: "Geolocation is not supported by your browser.", variant: "destructive" });
      return;
    }

    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const acc = position.coords.accuracy;

        const isClockOut = !!activeSession;
        
        if (isOutstationAssigned || activeSession?.attendance_type === 'OUTSTATION') {
          let outstationDist: number | undefined = undefined;
          const homeBranchCode = user?.branch || 'HQ';
          const homeBranchInfo = branches.find((b: any) => b.code === homeBranchCode || b.name === homeBranchCode);
          if (homeBranchInfo && homeBranchInfo.latitude && homeBranchInfo.longitude) {
            const bLat = parseFloat(homeBranchInfo.latitude);
            const bLng = parseFloat(homeBranchInfo.longitude);
            if (!isNaN(bLat) && !isNaN(bLng)) {
              const d = Math.round(haversineDistance(lat, lng, bLat, bLng));
              if (!isNaN(d)) outstationDist = d;
            }
          }
          performClockInOrOut(employeeId, "OUTSTATION", lat, lng, acc, outstationDist);
          return;
        }

        // Determine attendance type and target location code
        let attendance_type = "BRANCH";
        if (attendanceMode === 'temporary') attendance_type = "Temporary Assignment";
        else if (attendanceMode === 'multi') attendance_type = "Multi-Location";

        if (isClockOut && activeSession?.attendance_type) {
           attendance_type = activeSession.attendance_type;
        }

        let dist_meters: number | undefined = undefined;
        const targetBranchCode = isClockOut 
          ? (activeSession?.location || selectedLocation || user?.branch || 'HQ')
          : (attendanceMode === 'multi' ? (selectedLocation || allowedLocations[0]) : (selectedLocation || user?.branch || 'HQ'));

        // Photo verification is only required on Clock-In; Clock-Out is automatically approved
        const requiresPhoto = Boolean(
          !isClockOut &&
          (verificationPolicy?.verification_rule === "geofence_photo" || verificationPolicy?.verification_rule === "live_photo")
        );
        const skipGeofenceCheck = Boolean(
          verificationPolicy?.verification_rule === "live_photo"
        );

        const workspaceCompanyId = Number(getActiveCompanyId()) || 1;
        const employeeCompanyId = Number(verificationPolicy?.company_id || (user as any)?.company_id || 1);
        const branchInfo = workspaceCompanyId === employeeCompanyId
          ? branches.find((b: any) => (b.code === targetBranchCode || b.name === targetBranchCode) && Number(b.company_id || 1) === employeeCompanyId)
          : undefined;

        if (!skipGeofenceCheck) {
          if (!branchInfo || !branchInfo.latitude || !branchInfo.longitude || String(branchInfo.latitude).trim() === '' || String(branchInfo.longitude).trim() === '') {
            toast({ title: isClockOut ? "Clock Out Failed" : "Clock In Failed", description: "Your branch location coordinates are not configured in the system. Please contact HR.", variant: "destructive" });
            setLoading(false);
            return;
          }

          const latNum = parseFloat(branchInfo.latitude);
          const lngNum = parseFloat(branchInfo.longitude);
          const radius = branchInfo.radius || 50;

          if (isNaN(latNum) || isNaN(lngNum)) {
            toast({ title: isClockOut ? "Clock Out Failed" : "Clock In Failed", description: "Your branch location coordinates are invalid. Please contact HR.", variant: "destructive" });
            setLoading(false);
            return;
          }

          dist_meters = Math.round(haversineDistance(lat, lng, latNum, lngNum));

          if (isNaN(dist_meters)) {
            toast({ title: isClockOut ? "Clock Out Failed" : "Clock In Failed", description: "Unable to calculate distance to branch. Please try again.", variant: "destructive" });
            setLoading(false);
            return;
          }

          if (dist_meters > radius) {
            toast({
              title: isClockOut ? "Clock Out Failed — Outside Branch Radius" : "Clock In Failed — Outside Branch Radius",
              description: "You are outside your assigned branch radius. Please move inside the branch area and try again.",
              variant: "destructive"
            });
            setLoading(false);
            return;
          }
        }

        // Subsidiary photo verification: open live Rayhar Staff Portal camera modal
        if (requiresPhoto) {
          setLoading(false);
          setPendingPhotoPunch({
            employeeId: String(employeeId),
            attendanceType: attendance_type,
            branchName: branchInfo?.name || getBranchFullName(targetBranchCode),
            lat,
            lng,
            acc,
            dist: dist_meters,
            isClockOut,
          });
          setCameraModalOpen(true);
          return;
        }

        // Main company or standard geofence subsidiary: proceed immediately
        performClockInOrOut(employeeId, attendance_type, lat, lng, acc, dist_meters);
      },
      (error) => {
        setLoading(false);
        toast({ title: "Location Error", description: "Unable to retrieve your location.", variant: "destructive" });
      },
      { enableHighAccuracy: true }
    );
  };

  const confirmOutstationMode = () => {
    if (!pendingLocation) return;
    const {lat, lng, acc} = pendingLocation;
    const employeeId = user?.user_id || user?.id;
    
    if (acc <= 30) {
      setOutstationPromptOpen(false);
      let outstationDist: number | undefined = undefined;
      const homeBranchCode = user?.branch || 'HQ';
      const homeBranchInfo = branches.find((b: any) => b.code === homeBranchCode || b.name === homeBranchCode);
      if (homeBranchInfo && homeBranchInfo.latitude && homeBranchInfo.longitude) {
        const bLat = parseFloat(homeBranchInfo.latitude);
        const bLng = parseFloat(homeBranchInfo.longitude);
        if (!isNaN(bLat) && !isNaN(bLng)) {
          const d = Math.round(haversineDistance(lat, lng, bLat, bLng));
          if (!isNaN(d)) outstationDist = d;
        }
      }
      performClockInOrOut(employeeId, "OUTSTATION", lat, lng, acc, outstationDist);
    } else if (acc <= 50) {
      toast({ title: "Low Accuracy", description: "Location accuracy is currently low. Please move to an open area and try again", variant: "default" });
      // Keep prompt open or let user retry
    } else {
      toast({ title: "Location Error", description: "Accuracy too low (>50m) to clock in. Please try again outside.", variant: "destructive" });
    }
  };

  const handleUpdateLocation = () => {
    if (!navigator.geolocation) return;
    setOutstationLocationLoading(true);
    navigator.geolocation.getCurrentPosition(
      async (position) => {
        const lat = position.coords.latitude;
        const lng = position.coords.longitude;
        const acc = position.coords.accuracy;
        const employeeId = user?.user_id || user?.id;

        let dist_meters: number | undefined = undefined;
        const branchCode = activeSession?.location || selectedLocation || user?.branch || 'HQ';
        const branchInfo = branches.find((b: any) => b.code === branchCode || b.name === branchCode);
        if (branchInfo && branchInfo.latitude && branchInfo.longitude) {
          dist_meters = Math.round(haversineDistance(lat, lng, parseFloat(branchInfo.latitude), parseFloat(branchInfo.longitude)));
        }

        try {
          const response = await fetch(`${API_BASE_URL}/api/outstation/log-location`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              employee_id: employeeId,
              attendance_id: activeSession?.id || activeSession?.attendance_id,
              latitude: lat,
              longitude: lng,
              accuracy: acc,
              distance: dist_meters
            })
          });
          const result = await response.json();
          if (result.success) {
            if (isOutstationAssigned) {
              toast({ title: "Location Sent", description: "Your outstation location has been logged successfully." });
            } else {
              let desc = "Your location has been updated.";
              if (dist_meters !== undefined && !isNaN(dist_meters)) {
                const formatDist = (d: number) => d >= 1000 ? `${(d/1000).toFixed(1)} km` : `${d}m`;
                const oldDistStr = locationDistance !== null ? formatDist(locationDistance) : "unknown distance";
                const newDistStr = formatDist(dist_meters);
                desc = `Your current location changed from ${oldDistStr} to ${newDistStr} from ${branchInfo?.name || branchCode}.`;
              }
              toast({ title: "Location Sent", description: desc });
            }

            if (dist_meters !== undefined && !isNaN(dist_meters)) {
              if (activeSession) {
                setActiveSession((prev: any) => prev ? { ...prev, distance: dist_meters } : prev);
                setHistoryLogs((prevLogs: any[]) => prevLogs.map(log =>
                  (log.id === activeSession.id || log.attendance_id === activeSession.attendance_id)
                    ? { ...log, distance: dist_meters }
                    : log
                ));
              }
            }
            setLocationLastUpdated(new Date().toISOString());
            setLocationAccuracy(acc);
            setLocationDistance(dist_meters ?? null);
            setLocationCoords({lat, lng});

            // Also update aggregated location endpoint so tracker picks up latest coordinates
            try {
              await fetch(`${API_BASE_URL}/api/employee-location-update`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  user_id: employeeId,
                  latitude: lat,
                  longitude: lng,
                  accuracy: acc,
                  timestamp: new Date().toISOString()
                })
              });
            } catch (e) {
              // non-fatal
            }

            // If user has an active outstation assignment, check arrival status
            try {
              const checkRes = await fetch(`${API_BASE_URL}/api/outstation/check-arrival`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ user_id: employeeId, latitude: lat, longitude: lng })
              });
              const checkJson = await checkRes.json();
              if (checkJson && checkJson.success) {
                if (checkJson.arrived) {
                  toast({ title: 'Arrived at Assignment', description: `You are within ${checkJson.radius_m}m of the assignment destination.`, variant: 'default' });
                } else if (checkJson.distance_m != null) {
                  toast({ title: 'Not Yet Arrived', description: `You are ${checkJson.distance_m}m away from the assignment destination (required ${checkJson.radius_m}m).`, variant: 'default' });
                }
              }
            } catch (e) {
              // ignore
            }
          } else {
            throw new Error(result.error);
          }
        } catch (e: any) {
          toast({ title: "Update Failed", description: e.message || "Failed to log location", variant: "destructive" });
        } finally {
          setOutstationLocationLoading(false);
        }
      },
      (err) => {
        setOutstationLocationLoading(false);
        toast({ title: "Location Error", description: "Unable to get location", variant: "destructive" });
      },
      { enableHighAccuracy: true }
    );
  };


  // Calculate shift progress percentage (based on 9 hours standard shift)
  // Office hours start at 08:30 AM (MYT). Clock-ins earlier than 08:30 are not counted,
  // so the shift is treated as starting at 08:30 (=> Est. Out 05:30 PM for a 9-hour day).
  const getEffectiveShiftStartMs = (clockInMs: number) => {
    const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
    const myt = new Date(clockInMs + MYT_OFFSET_MS);
    const officeStartMs = Date.UTC(myt.getUTCFullYear(), myt.getUTCMonth(), myt.getUTCDate(), 8, 30) - MYT_OFFSET_MS;
    return Math.max(clockInMs, officeStartMs);
  };

  const getShiftProgress = () => {
    if (!activeSession || !activeSession.clock_in) return 0;
    
    let clockInStr = activeSession.clock_in;
    if (typeof clockInStr === "string") {
      clockInStr = clockInStr.replace(" ", "T");
      if (!clockInStr.endsWith("Z") && !clockInStr.includes("+") && (clockInStr.length < 19 || !clockInStr.substring(10).includes("-"))) {
        clockInStr += "Z";
      }
    }
    
    const start = getEffectiveShiftStartMs(new Date(clockInStr).getTime());
    const now = currentTime.getTime();
    const elapsedMs = now - start;
    const nineHoursMs = 9 * 60 * 60 * 1000;
    
    // Calculate ratio and clamp between 0 and 1
    return Math.min(Math.max(elapsedMs / nineHoursMs, 0), 1);
  };

  const getEstClockOutTime = () => {
    if (!activeSession || !activeSession.clock_in) return "--:--";
    
    let clockInStr = activeSession.clock_in;
    if (typeof clockInStr === "string") {
      clockInStr = clockInStr.replace(" ", "T");
      if (!clockInStr.endsWith("Z") && !clockInStr.includes("+") && (clockInStr.length < 19 || !clockInStr.substring(10).includes("-"))) {
        clockInStr += "Z";
      }
    }
    
    const parsed = activeSession.clock_in instanceof Date ? activeSession.clock_in : new Date(clockInStr);
    if (Number.isNaN(parsed.getTime())) return "--:--";
    
    const estEnd = new Date(getEffectiveShiftStartMs(parsed.getTime()) + 9 * 60 * 60 * 1000);
    return estEnd.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });
  };

  const shiftProgress = getShiftProgress();

  const displayedLogs = historyLogs
    .filter(log => {
      if (statusFilter === "ALL") return true;
      const isLate = String(log.status).toUpperCase().includes("LATE") || 
                     (log.status === "Present" && log.late && !["00:00", "--", "00h 00m", "0 Min"].includes(log.late));
      if (statusFilter === "LATE") {
        return isLate;
      }
      if (statusFilter === "ON TIME") {
        return ["Present", "ON TIME", "Present (On Time)"].includes(log.status) && !isLate;
      }
      if (statusFilter === "ABSENT") {
        return log.status === "Absent";
      }
      if (statusFilter === "ON LEAVE") {
        return ["Leave", "On Leave", "Approved Leave", "Company Leave"].includes(log.status);
      }
      return log.status === statusFilter;
    })
    .filter(log => {
      if (viewMode === "month") return true;
      return String(log.date || '').slice(0, 10) === String(selectedDate || '').slice(0, 10);
    });

  // Compute chronological daily Rest Time per date from all logs + active session
  const dailyRestByDate = useMemo(() => {
    const map = new Map<string, any[]>();
    historyLogs.forEach((l: any) => {
      if (!l) return;
      const dKey = String(l.date || '').slice(0, 10);
      if (!dKey) return;
      if (!map.has(dKey)) map.set(dKey, []);
      map.get(dKey)!.push(l);
    });
    if (activeSession && (activeSession.clock_in || activeSession.time_in)) {
      const aDate = activeSession.date
        ? String(activeSession.date).slice(0, 10)
        : new Date(activeSession.clock_in).toLocaleDateString('en-CA');
      if (aDate) {
        const list = [...(map.get(aDate) || [])];
        const idx = list.findIndex(
          (l: any) =>
            (l.attendance_id && activeSession.attendance_id && l.attendance_id === activeSession.attendance_id) ||
            (l.id && activeSession.id && l.id === activeSession.id)
        );
        if (idx >= 0) list[idx] = { ...list[idx], ...activeSession };
        else list.push(activeSession);
        map.set(aDate, list);
      }
    }
    const result = new Map<string, string>();
    map.forEach((dayLogs, dKey) => {
      const sessions: any[] = [];
      dayLogs.forEach((l) => {
        if (Array.isArray(l.sessions) && l.sessions.length > 0) {
          sessions.push(...l.sessions);
        } else if (l.clock_in || l.time_in) {
          sessions.push(l);
        }
      });
      if (sessions.length > 0) {
        result.set(dKey, calculateTotalRestMinutes({ sessions }));
      } else {
        result.set(dKey, '--');
      }
    });
    return result;
  }, [historyLogs, activeSession]);

  // Pagination calculations
  const totalRows = displayedLogs.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const pagedLogs = displayedLogs.slice((page - 1) * pageSize, page * pageSize);

  // Reset page when filters or month change
  useEffect(() => {
    setPage(1);
  }, [statusFilter, selectedMonth, selectedYear, pageSize, viewMode]);

  // KPI calculations for Month view
  const companyLeaveCount = historyLogs.filter(l => l.status === "Company Leave").length;
  const approvedLeaveCount = historyLogs.filter(l => {
    if (l.status !== "Leave") return false;
    if (l.leave_status) return (String(l.leave_status).toLowerCase() === "approved");
    return true; // assume backend marks only approved leaves as 'Leave' when leave_status absent
  }).length;

  const calculateTotalWorkdaysUpTo = (year: number, month: number) => {
    const today = new Date();
    const isCurrentMonth = (today.getFullYear() === year && (today.getMonth() + 1) === month);
    const lastDay = new Date(year, month, 0).getDate();
    const endDay = isCurrentMonth ? today.getDate() : lastDay;
    const empCreatedAtStr = user?.created_at ? new Date(user.created_at).toISOString().split('T')[0] : null;

    let count = 0;
    for (let d = 1; d <= endDay; d++) {
      const dt = new Date(year, month - 1, d);
      const wk = dt.getDay(); // 0 Sun - 6 Sat
      // Friday (5) is always off
      if (wk === 5) continue;
      // Saturday (6) is off only in Week 1 (days 1-7)
      if (wk === 6 && d <= 7) continue;

      if (empCreatedAtStr) {
        const dateStr = dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
        if (dateStr < empCreatedAtStr) continue;
      }

      count++;
    }
    return count;
  };

  const totalWorkdays = calculateTotalWorkdaysUpTo(selectedYear, selectedMonth);

  const parseHoursStrToNum = (val: string | number | undefined) => {
    if (!val) return 0;
    if (typeof val === 'number') return val;
    const parts = val.toString().split(':');
    if (parts.length === 2) {
      return parseInt(parts[0], 10) + (parseInt(parts[1], 10) / 60);
    }
    return parseFloat(val.toString()) || 0;
  };

  const isStatsLoading = initialFetch || fetchingHistory;

  return (
    <div className="relative flex flex-col mx-auto w-full animate-in fade-in duration-700">


      <div className="relative z-10 flex-1 flex flex-col lg:flex-row items-center lg:items-stretch justify-center gap-5 lg:gap-6 pb-6 w-full w-full">

        {/* Main Clocking Card */}
        <div className="border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] w-full max-w-[340px] sm:max-w-md lg:flex-1 hover:shadow-lg transition-shadow duration-300 p-4 sm:p-5 md:p-6 flex flex-col items-center relative overflow-hidden lg:self-start">

          {user ? (
            <div className="flex-1 flex flex-col items-center justify-between w-full h-full">
              {/* Header section inside card */}
              <div className="flex flex-col items-center gap-0.5 mb-4 sm:mb-6">
                {initialFetch ? (
                  <>
                    <Skeleton className="h-8 sm:h-10 w-36 sm:w-44 mb-1.5" />
                    <Skeleton className="h-4 w-40 sm:w-48" />
                  </>
                ) : (
                  <>
                    <div className="text-2xl sm:text-3xl md:text-4xl font-black text-foreground tracking-tight font-mono drop-shadow-sm">
                      {currentTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true })}
                    </div>
                    <div className="text-foreground font-semibold text-[11px] sm:text-xs md:text-sm tracking-wide">
                      {currentTime.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })}
                    </div>
                  </>
                )}
              </div>

              {/* Attendance Exempt Banner */}
              {!initialFetch && attendanceStatus && attendanceStatus.type === "ATTENDANCE_EXEMPT" && !activeSession && (
                <div className="w-full mb-4 px-3 py-2.5 bg-teal-50 dark:bg-teal-950/40 border border-teal-200 dark:border-teal-900/50 rounded-lg text-center shadow-inner">
                  <p className="text-xs font-bold text-teal-700 dark:text-teal-300">
                    Attendance Exempt (Approver Only)
                  </p>
                  <p className="text-[10px] font-medium text-teal-600/90 dark:text-teal-400/80 mt-0.5">
                    Clock-in and clock-out are not required for your role, and you are excluded from Absent reports.
                  </p>
                </div>
              )}

              {/* Company Leave Banner */}
              {!initialFetch && attendanceStatus && attendanceStatus.type === "COMPANY_LEAVE" && !activeSession && (
                <div className="w-full mb-4 px-3 py-2 bg-purple-50 dark:bg-purple-950/40 border border-purple-200 dark:border-purple-900/50 rounded-lg text-center shadow-inner">
                  <p className="text-xs font-bold text-purple-700 dark:text-purple-400">
                    🏢 Company Leave Today
                  </p>
                  <p className="text-[10px] font-semibold text-purple-600/80 dark:text-purple-400/80 mt-0.5 uppercase tracking-wider">
                    {attendanceStatus.name}
                  </p>
                  <p className="text-[9px] text-purple-500/90 dark:text-purple-400/70 mt-1 italic">
                    Attendance is not required today.
                  </p>
                </div>
              )}

              {/* Half-Day Leave & Required Working Session Banner */}
              {!initialFetch &&
                attendanceStatus &&
                (attendanceStatus.type === "HALF_DAY_PM" || attendanceStatus.type === "HALF_DAY_AM") && (() => {
                  const isHalfPm = attendanceStatus.type === "HALF_DAY_PM";
                  const statusMeta = getHalfDayStatusMeta(
                    attendanceStatus.trackingStatus ||
                      (activeSession ? "Working Session In Progress" : "Pending Attendance")
                  );
                  return (
                    <div className="w-full mb-4 px-3.5 py-2.5 bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200 dark:border-purple-800/70 rounded-xl text-left space-y-1.5 shadow-2xs">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-[11px] font-bold uppercase tracking-wider text-[#942392] dark:text-purple-300">
                          🏖️ {attendanceStatus.name || (isHalfPm ? "Half Day • Afternoon (PM)" : "Half Day • Morning (AM)")}
                        </span>
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[9px] font-black uppercase tracking-wider border ${statusMeta.badgeClass}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                      <p className="text-[10px] font-semibold text-foreground/90 leading-snug">
                        {isHalfPm
                          ? "After the rest period you are On Leave — before the rest period you still need to come to the office and complete Morning Session Clock In & Clock Out."
                          : "Before the rest period you are On Leave — after the rest period you still need to come to the office and complete Afternoon Session Clock In & Clock Out."}
                      </p>
                      <div className="grid grid-cols-1 gap-1 pt-0.5 text-[10px] font-bold">
                        <span className="text-amber-700 dark:text-amber-300">
                          ☀️ {attendanceStatus.workingSessionLabel}
                        </span>
                        <span className="text-sky-700 dark:text-sky-300">
                          🏖️ {attendanceStatus.leaveSessionLabel}
                        </span>
                      </div>
                    </div>
                  );
                })()}

              {/* Central Circular Button - compact and clean */}
              <div className="relative w-36 h-36 sm:w-44 sm:h-44 md:w-48 md:h-48 flex items-center justify-center mb-4 sm:mb-6 group">
                {initialFetch ? (
                  <Skeleton className="w-28 h-28 sm:w-36 sm:h-36 md:w-38 md:h-38 rounded-full" />
                ) : (
                  <>
                    {/* Outer pulsing rings for active session */}
                    {activeSession && (
                      <>
                        <div className="absolute inset-0 rounded-full border-[4px] sm:border-[6px] border-emerald-100 dark:border-emerald-900/30 opacity-50" />
                        {/* Dynamic Progress Ring */}
                        <svg className="absolute inset-0 w-full h-full transform -rotate-90 pointer-events-none" viewBox="0 0 100 100">
                          <circle cx="50" cy="50" r="46" fill="none" stroke="currentColor" strokeWidth="6" className="text-muted/30 dark:text-muted" />
                          <circle
                            cx="50" cy="50" r="46"
                            fill="none"
                            stroke="#942392"
                            strokeWidth="6"
                            strokeDasharray={289.027}
                            strokeDashoffset={289.027 - (shiftProgress * 289.027)}
                            strokeLinecap="round"
                            className="animate-pulse"
                            style={{ transition: 'stroke-dashoffset 1s ease-in-out' }}
                          />
                        </svg>
                      </>
                    )}

                    {/* Outer pulsing rings for inactive session */}
                    {!activeSession && (
                      <>
                        <div className="absolute inset-0 rounded-full bg-purple-50/50 dark:bg-purple-900/20 animate-pulse pointer-events-none" style={{ transform: 'scale(1.15)' }} />
                        <div className="absolute inset-2 rounded-full bg-purple-100/30 dark:bg-purple-800/10 animate-ping pointer-events-none" style={{ animationDuration: '3s' }} />
                      </>
                    )}

                    <button
                      onClick={handleAttendanceAction}
                      disabled={loading || (attendanceStatus && !attendanceStatus.clockInAllowed && !activeSession)}
                      className={`relative w-28 h-28 sm:w-36 sm:h-36 md:w-38 md:h-38 rounded-full flex flex-col items-center justify-center gap-1 sm:gap-1.5 p-2.5 overflow-hidden transition-all duration-300 transform hover:scale-[1.02] active:scale-[0.96] shadow-2xl focus:outline-none focus:ring-4 focus:ring-offset-4 dark:focus:ring-offset-card touch-target ${
                        activeSession
                        ? "bg-card dark:bg-card border-[3px] border-emerald-500 focus:ring-emerald-200 dark:focus:ring-emerald-800 text-emerald-600 dark:text-emerald-400 shadow-emerald-500/20"
                        : attendanceStatus && !attendanceStatus.clockInAllowed
                        ? "bg-purple-100 dark:bg-purple-950/60 border-[3px] border-purple-500 text-purple-600 dark:text-purple-400 shadow-purple-500/10 cursor-not-allowed"
                        : "bg-gradient-to-tr from-[#5e0080] via-[#942392] to-purple-500 focus:ring-purple-200 dark:focus:ring-purple-800 text-white shadow-purple-500/40"
                        }`}
                      aria-label={activeSession ? "Clock out - End shift" : (attendanceStatus && !attendanceStatus.clockInAllowed) ? (attendanceStatus.type === "ATTENDANCE_EXEMPT" ? "Attendance Exempt - No clock-in required" : "Company Leave - Clock-in disabled") : "Clock in - Start shift"}
                    >
                      {loading ? (
                        <Loader2 className={`animate-spin w-6 h-6 sm:w-8 sm:h-8 ${activeSession ? "text-emerald-500" : "text-white"}`} />
                      ) : activeSession ? (
                        <>
                          <Clock className="w-6 h-6 sm:w-8 sm:h-8 text-emerald-500 dark:text-emerald-400 mb-0.5" />
                          <span className="font-semibold tracking-widest text-xs sm:text-sm md:text-base">END SHIFT</span>
                        </>
                      ) : attendanceStatus && !attendanceStatus.clockInAllowed ? (
                        attendanceStatus.type === "ATTENDANCE_EXEMPT" ? (
                          <>
                            <Sparkles className="w-5 h-5 sm:w-7 sm:h-7 text-purple-500 shrink-0 animate-pulse" />
                            <span className="font-bold tracking-wider text-[10px] sm:text-xs text-purple-700 dark:text-purple-400 text-center uppercase leading-tight">
                              EXEMPT
                            </span>
                            <span className="font-medium text-[8px] sm:text-[10px] text-purple-600/90 dark:text-purple-400/80 text-center leading-tight max-w-[85%]">
                              No Clock-In
                            </span>
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-5 h-5 sm:w-7 sm:h-7 text-purple-500 shrink-0 animate-pulse" />
                            <span className="font-bold tracking-wide text-[9px] sm:text-[11px] text-purple-700 dark:text-purple-400 text-center uppercase max-w-[86%] leading-tight line-clamp-2 break-words">
                              {attendanceStatus.name || "Company Leave"}
                            </span>
                          </>
                        )
                      ) : (
                        <>
                          <Hand className="w-6 h-6 sm:w-8 sm:h-8 text-white/90 drop-shadow-md mb-0.5 animate-bounce" style={{ animationDuration: '2s' }} />
                          <span className="font-semibold tracking-widest text-sm sm:text-base md:text-lg drop-shadow-md">CLOCK IN</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>

              {initialFetch ? (
                <div className="w-full mb-3 flex items-center justify-between bg-muted/30 px-3 py-2.5 rounded-xl border border-border/50">
                  <div className="flex items-center gap-2">
                    <Skeleton className="w-3.5 h-3.5 rounded-full shrink-0" />
                    <div className="flex flex-col gap-1">
                      <Skeleton className="h-2.5 w-24" />
                      <Skeleton className="h-3.5 w-16" />
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* Working Location Selector — shown before clock-in for multi-location employees */}
                  {!activeSession && attendanceMode === 'multi' && allowedLocations.length > 1 && (
                    <div className="w-full mb-3 bg-purple-50/60 dark:bg-purple-950/20 border border-purple-200 dark:border-purple-900/50 rounded-xl p-3">
                      <div className="flex items-center justify-between mb-1.5">
                        <div className="flex items-center gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                          <span className="text-[10px] font-bold text-purple-700 dark:text-purple-400 uppercase tracking-wider">Working Location</span>
                        </div>
                        {isTemporaryAssignmentPeriod && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-purple-100 text-[#942392] dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-xs">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#942392] dark:bg-purple-400 animate-pulse" />
                            (TEMPORARY BRANCH)
                          </span>
                        )}
                      </div>
                      <Select value={selectedLocation} onValueChange={setSelectedLocation}>
                        <SelectTrigger className="w-full bg-card h-10 text-xs font-bold border-purple-200 dark:border-purple-800 shadow-xs focus:ring-1 focus:ring-[#942392]">
                          <SelectValue placeholder="Select working location..." />
                        </SelectTrigger>
                        <SelectContent>
                          {allowedLocations.map((loc, i) => (
                            <SelectItem key={i} value={loc} className="text-xs font-bold cursor-pointer">
                              <div className="flex items-center gap-2">
                                <span>{(branchMap[loc] || BRANCH_NAMES[loc]) ? `${loc} - ${toProperCase(branchMap[loc] || BRANCH_NAMES[loc])}` : loc}</span>
                                {activeTempAssignment && (activeTempAssignment.location === loc || activeTempAssignment.temp_branch === loc) && (
                                  <span className="text-[9px] font-semibold text-[#942392] dark:text-purple-400">(TEMPORARY BRANCH)</span>
                                )}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[9px] text-purple-500/80 dark:text-purple-400/60 mt-1.5 font-medium">Select your working branch before clocking in.</p>
                    </div>
                  )}

                  {/* Single location display when NOT multi-mode */}
                  {!activeSession && attendanceMode !== 'multi' && selectedLocation && (
                    <div className="w-full mb-3 flex items-center justify-between bg-muted/30 px-3 py-2 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-foreground flex-shrink-0" />
                        <div className="flex flex-col">
                          <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">Working Location</span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-foreground">{selectedLocation}</span>
                            {isTemporaryAssignmentPeriod && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-purple-100 text-[#942392] dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#942392] dark:bg-purple-400 animate-pulse" />
                                (TEMPORARY BRANCH)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Location display during active session */}
                  {activeSession && (activeSession.location || selectedLocation) && (
                    <div className="w-full mb-3 flex items-center justify-between bg-muted/30 px-3 py-2 rounded-xl border border-border/50">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
                        <div className="flex flex-col">
                          <span className="text-[9px] font-bold text-foreground uppercase tracking-wider">Working Location</span>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold text-foreground">{activeSession.location || selectedLocation}</span>
                            {isTemporaryAssignmentPeriod && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-bold uppercase tracking-wider bg-purple-100 text-[#942392] dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-xs">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#942392] dark:bg-purple-400 animate-pulse" />
                                (TEMPORARY BRANCH)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="flex items-center justify-center gap-1.5 text-[10px] sm:text-xs font-bold mb-3 sm:mb-4 w-full">
                {initialFetch ? (
                  <Skeleton className="h-4 w-28" />
                ) : activeSession ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                    <span className="text-emerald-600 dark:text-emerald-400">Shift in progress ({Math.round(shiftProgress * 100)}%)...</span>
                  </>
                ) : attendanceStatus && !attendanceStatus.clockInAllowed ? (
                  <>
                    <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse"></span>
                    <span className="text-purple-600 dark:text-purple-400">Company Leave Active</span>
                  </>
                ) : (
                  <>
                    <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse"></span>
                    <span className="text-purple-600 dark:text-purple-400">Ready to start</span>
                  </>
                )}
              </div>
              <div className="w-full mt-4 rounded-xl border border-border bg-muted/20 p-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-[9px] font-bold uppercase tracking-[0.18em] text-foreground">Location Status</span>
                  {initialFetch ? (
                    <Skeleton className="h-4 w-14 rounded-full" />
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[9px] font-bold text-emerald-700">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Active
                    </span>
                  )}
                </div>

                <div className="space-y-2 text-xs text-foreground">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Last updated</span>
                    {initialFetch ? (
                      <Skeleton className="h-3.5 w-28" />
                    ) : (
                      <span className="font-bold">{locationLastUpdated ? formatFullDateTime(locationLastUpdated).toUpperCase() : "-"}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Coordinates</span>
                    {initialFetch ? (
                      <Skeleton className="h-3.5 w-32" />
                    ) : (
                      <span className="font-bold font-mono text-[10px]">{locationCoords ? `${locationCoords.lat.toFixed(7)}, ${locationCoords.lng.toFixed(7)}` : "-"}</span>
                    )}
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-foreground">Distance</span>
                    {initialFetch ? (
                      <Skeleton className="h-3.5 w-14" />
                    ) : (
                      <span className="font-bold">{locationDistance !== null ? `${Math.round(locationDistance)} m` : "-"}</span>
                    )}
                  </div>
                </div>

                {!initialFetch && activeSession && (
                  <Button
                    type="button"
                    onClick={handleUpdateLocation}
                    disabled={outstationLocationLoading}
                    className="mt-3 w-full bg-[#942392] hover:bg-[#5f007d] text-white rounded-full h-10 font-black text-[11px] uppercase tracking-widest border-b-[4px] border-[#a300cc] active:border-b-0 active:translate-y-[4px] transition-all"
                  >
                    {outstationLocationLoading ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <MapPin className="w-4 h-4 mr-2" />}
                    Update Location
                  </Button>
                )}
              </div>

              {/* Bottom Details Row - table style */}
              <div className="w-full border border-border/50 rounded-lg overflow-hidden mt-3 sm:mt-4">
                <div className="grid grid-cols-3 divide-x divide-border/50">
                  <div className="flex flex-col items-center py-3 px-2 gap-1 bg-muted/20">
                    <div className="w-7 h-7 rounded-full bg-purple-50 dark:bg-purple-950/30 text-[#942392] dark:text-purple-400 flex items-center justify-center">
                      <Clock className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[9px] uppercase font-bold text-foreground tracking-wider text-center">Clock In</span>
                    {initialFetch ? (
                      <Skeleton className="h-4 w-14 mt-0.5" />
                    ) : (
                      <span className="text-[11px] sm:text-xs font-bold text-foreground tabular-nums">
                        {activeSession ? formatAttendanceTime(activeSession.clock_in) : "--:--"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col items-center py-3 px-2 gap-1 bg-muted/20">
                    <div className="w-7 h-7 rounded-full bg-rose-50 dark:bg-rose-950/30 text-rose-500 dark:text-rose-400 flex items-center justify-center">
                      <Clock className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[9px] uppercase font-bold text-foreground tracking-wider text-center">
                      {activeSession ? "Est. Out" : "Clock Out"}
                    </span>
                    {initialFetch ? (
                      <Skeleton className="h-4 w-14 mt-0.5" />
                    ) : (
                      <span className="text-[11px] sm:text-xs font-bold text-foreground tabular-nums">
                        {activeSession ? getEstClockOutTime() : "--:--"}
                      </span>
                    )}
                  </div>

                  <div className="flex flex-col items-center py-3 px-2 gap-1 bg-muted/20">
                    <div className="w-7 h-7 rounded-full bg-emerald-50 dark:bg-emerald-950/30 text-emerald-500 dark:text-emerald-400 flex items-center justify-center">
                      <Timer className="w-3.5 h-3.5" />
                    </div>
                    <span className="text-[9px] uppercase font-bold text-foreground tracking-wider text-center">Working Hrs</span>
                    {initialFetch ? (
                      <Skeleton className="h-4 w-14 mt-0.5" />
                    ) : (
                      <span className="text-[11px] sm:text-xs font-bold text-foreground font-mono tabular-nums whitespace-nowrap">
                        {workingHrs}
                      </span>
                    )}
                  </div>
                </div>
              </div>

            </div>
          ) : (
            <div className="py-10 sm:py-16 space-y-3 text-center">
              <div className="w-16 h-16 sm:w-20 sm:h-20 bg-muted rounded-full flex items-center justify-center mx-auto mb-4 sm:mb-6">
                <Fingerprint className="w-8 h-8 sm:w-10 sm:h-10 text-foreground" />
              </div>
              <p className="text-lg sm:text-xl text-foreground font-bold">Authentication Required</p>
              <p className="text-foreground text-sm">Please log in to your account to record attendance.</p>
            </div>
          )}
        </div>

        
        {/* RIGHT PANEL: Stats & Timeline */}
        <div className="flex-1 flex flex-col gap-4 sm:gap-6 w-full lg:max-w-none max-w-2xl">
          
          {/* 4 Stat Cards Grid */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4">
            
            {/* Stat Card 1: Total Hours Today */}
            <div className="kpi-card-bottom-shadow border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] transition-shadow duration-300 p-4 flex flex-col items-center justify-center relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-2 opacity-10">
                <Clock className="w-10 h-10 text-[#942392]" />
              </div>
              <div className="w-8 h-8 rounded-full bg-purple-50 dark:bg-purple-900/30 flex items-center justify-center mb-2 shadow-sm">
                 <Clock className="w-4 h-4 text-[#942392] dark:text-purple-400" />
              </div>
              {isStatsLoading ? (
                <Skeleton className="h-7 w-20 my-0.5" />
              ) : (
                <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {stats.totalHoursToday} <span className="text-xs text-foreground">hrs</span>
                </div>
              )}
              <div className="text-[10px] sm:text-xs font-bold text-foreground uppercase tracking-widest mt-1">
                Total Today
              </div>
            </div>

            {/* Stat Card 2: Today Rest */}
            <div className="kpi-card-bottom-shadow border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] transition-shadow duration-300 p-4 flex flex-col items-center justify-center relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-2 opacity-10">
                <Coffee className="w-10 h-10 text-[#942392]" />
              </div>
              <div className="w-8 h-8 rounded-full bg-amber-50 dark:bg-amber-900/30 flex items-center justify-center mb-2 shadow-sm">
                 <Coffee className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              </div>
              {isStatsLoading ? (
                <Skeleton className="h-7 w-20 my-0.5" />
              ) : (
                <div className="text-lg sm:text-xl font-black text-foreground font-mono text-center" title={stats.todayRestMinutes > 0 ? `${stats.todayRestMinutes} minutes` : undefined}>
                  {stats.todayRest}
                </div>
              )}
              <div className="text-[10px] sm:text-xs font-bold text-foreground uppercase tracking-widest mt-1">
                Today Rest
              </div>
            </div>

            {/* Stat Card 3: Total Hours Month */}
            <div className="kpi-card-bottom-shadow border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] transition-shadow duration-300 p-4 flex flex-col items-center justify-center relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-2 opacity-10">
                <FileText className="w-10 h-10 text-[#942392]" />
              </div>
              <div className="w-8 h-8 rounded-full bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center mb-2 shadow-sm">
                 <FileText className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              {isStatsLoading ? (
                <Skeleton className="h-7 w-20 my-0.5" />
              ) : (
                <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {stats.totalHoursMonth} <span className="text-xs text-foreground">hrs</span>
                </div>
              )}
              <div className="text-[10px] sm:text-xs font-bold text-foreground uppercase tracking-widest mt-1">
                Total This Month
              </div>
            </div>

            {/* Stat Card 4: Overtime This Month */}
            <div className="kpi-card-bottom-shadow border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] transition-shadow duration-300 p-4 flex flex-col items-center justify-center relative overflow-hidden group">
              <div className="absolute top-0 right-0 p-2 opacity-10">
                <Fingerprint className="w-10 h-10 text-[#942392]" />
              </div>
              <div className="w-8 h-8 rounded-full bg-rose-50 dark:bg-rose-900/30 flex items-center justify-center mb-2 shadow-sm">
                 <Fingerprint className="w-4 h-4 text-rose-600 dark:text-rose-400" />
              </div>
              {isStatsLoading ? (
                <Skeleton className="h-7 w-20 my-0.5" />
              ) : (
                <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
                  {stats.overtimeMonth} <span className="text-xs text-foreground">hrs</span>
                </div>
              )}
              <div className="text-[10px] sm:text-xs font-bold text-foreground uppercase tracking-widest mt-1">
                OT This Month
              </div>
            </div>

          </div>

          {/* Timeline Bar Card */}
          <div className="border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] hover:shadow-lg transition-shadow duration-300 p-5 sm:p-6 flex flex-col relative overflow-hidden min-h-[220px]">
            <h3 className="text-xs font-bold text-foreground uppercase tracking-widest mb-6">
              Monthly Attendance Breakdown
            </h3>

            {/* Stats Overview */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase font-bold text-foreground flex items-center gap-1.5">
                   Total Working
                </span>
                {isStatsLoading ? (
                  <Skeleton className="h-5 w-20 mt-0.5" />
                ) : (
                  <span className="text-sm font-semibold font-mono">{stats.totalHoursMonth} hrs</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase font-bold text-emerald-600 flex items-center gap-1.5">
                   Productive
                </span>
                {isStatsLoading ? (
                  <Skeleton className="h-5 w-20 mt-0.5" />
                ) : (
                  <span className="text-sm font-semibold font-mono">{stats.productiveHours} hrs</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase font-bold text-yellow-600 flex items-center gap-1.5">
                   Break Hours
                </span>
                {isStatsLoading ? (
                  <Skeleton className="h-5 w-20 mt-0.5" />
                ) : (
                  <span className="text-sm font-semibold font-mono">{stats.breakHours}</span>
                )}
              </div>
              <div className="flex flex-col gap-1">
                <span className="text-[10px] uppercase font-bold text-blue-600 flex items-center gap-1.5">
                   Overtime
                </span>
                {isStatsLoading ? (
                  <Skeleton className="h-5 w-20 mt-0.5" />
                ) : (
                  <span className="text-sm font-semibold font-mono">{stats.overtimeMonth} hrs</span>
                )}
              </div>
            </div>

            {/* Visual Timeline Bar */}
            <div className="w-full h-4 sm:h-5 bg-muted rounded-full flex overflow-hidden shadow-inner mt-auto mb-2">
               {isStatsLoading ? (
                 <Skeleton className="w-full h-full rounded-full" />
               ) : (() => {
                  const today = new Date();
                  today.setHours(23, 59, 59, 999);
                  const lastDay = new Date(selectedYear, selectedMonth, 0).getDate();
                  
                  const groupedBlocks: { status: string; count: number }[] = [];
                  let currentStatus: string | null = null;
                  let currentCount = 0;
                  let totalWorkingDays = 0;
                  
                  for (let d = 1; d <= lastDay; d++) {
                    const dt = new Date(selectedYear, selectedMonth - 1, d);
                    const wk = dt.getDay();
                    if (wk === 5) continue;
                    if (wk === 6 && d <= 7) continue;
                    
                    totalWorkingDays++;
                    const dateStr = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
                    const log = historyLogs.find(l => l.date && l.date.startsWith(dateStr));
                    
                    let status = "Future";
                    if (dt <= today) {
                      if (log) {
                        status = log.status;
                        if (status.toUpperCase() === "LATE" || String(status).toUpperCase().includes("LATE") || ((status === "Present" || status === "Present (On Time)") && (log.is_late === 1 || log.is_late === true))) {
                          status = "Present (Late)";
                        } else if (status === "Present") {
                          status = "Present (On Time)";
                        } else if (status === "Approved Leave" || status === "On Leave") {
                          status = "Leave";
                        }
                      } else {
                        status = "Absent";
                      }
                    }
                    
                    if (status === currentStatus) {
                      currentCount++;
                    } else {
                      if (currentStatus) {
                        groupedBlocks.push({ status: currentStatus, count: currentCount });
                      }
                      currentStatus = status;
                      currentCount = 1;
                    }
                  }
                  
                  if (currentStatus) {
                    groupedBlocks.push({ status: currentStatus, count: currentCount });
                  }
                  
                  return groupedBlocks.map((block, idx) => {
                    let bgColor = "bg-muted dark:bg-slate-700/50";
                    const s = block.status.toLowerCase();
                    if (s === "present (on time)" || s === "present") bgColor = "bg-emerald-500";
                    else if (s === "present (late)" || s === "late" || s.includes("late")) bgColor = "bg-yellow-500";
                    else if (s === "company leave") bgColor = "bg-purple-500";
                    else if (block.status === "Outstation") bgColor = "bg-pink-500";
                    else if (block.status === "Leave" || block.status === "On Leave" || block.status === "Approved Leave") bgColor = "bg-blue-500";
                    else if (block.status === "Absent") bgColor = "bg-red-500";
                    
                    return (
                      <div 
                        key={idx} 
                        className={`${bgColor} h-full transition-all duration-1000`} 
                        style={{ width: `${(block.count / totalWorkingDays) * 100}%` }}
                        title={`${block.status} (${block.count} days)`}
                      ></div>
                    );
                  });
               })()}
            </div>
            
            {/* Timeline Axis Markers */}
              <div className="flex justify-between items-center text-[9px] font-bold text-foreground mt-2 px-1">
                 <span>Week 1</span>
                 <span>Week 2</span>
                 <span>Week 3</span>
                 <span>Week 4</span>
              </div>
            </div>

                        {/* Active Temporary Assignment Card */}
            <div className="border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] hover:shadow-lg transition-shadow duration-300 p-5 sm:p-6 flex flex-col relative overflow-hidden">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-bold text-foreground uppercase tracking-widest">
                  Active Temporary Assignment
                </h3>
              </div>
              
              {initialFetch || loadingTempAssignments ? (
                <div className="flex flex-col gap-4 mt-2">
                  <div className="py-5 px-4 bg-muted/20 rounded-lg border border-border/50 flex flex-col items-center justify-center gap-2">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-3 w-64 max-w-full" />
                  </div>
                </div>
              ) : (() => {
                const now = new Date();
                now.setHours(0,0,0,0);
                
                const parseLocalDate = (dStr: string) => {
                  if (!dStr) return new Date();
                  const dateOnly = dStr.split('T')[0];
                  const parts = dateOnly.split('-').map(Number);
                  if (parts.length === 3) {
                    return new Date(parts[0], parts[1] - 1, parts[2]);
                  }
                  const d = new Date(dStr);
                  d.setHours(0, 0, 0, 0);
                  return d;
                };

                const parseLocalEndDate = (dStr?: string) => {
                  if (!dStr) return new Date(2099, 11, 31, 23, 59, 59);
                  const dateOnly = dStr.split('T')[0];
                  const parts = dateOnly.split('-').map(Number);
                  if (parts.length === 3) {
                    return new Date(parts[0], parts[1] - 1, parts[2], 23, 59, 59, 999);
                  }
                  const d = new Date(dStr);
                  d.setHours(23, 59, 59, 999);
                  return d;
                };

                const activeAssignment = tempAssignments.find(a => {
                  if (a.status !== 'Active') return false;
                  const startDate = parseLocalDate(a.start_date);
                  const endDate = parseLocalEndDate(a.end_date);
                  return startDate <= now && endDate >= now;
                });

                const fmtDate = (dStr: string) => {
                  if (!dStr) return '';
                  const p = dStr.split('T')[0].split('-').map(Number);
                  const d = p.length === 3 ? new Date(p[0], p[1] - 1, p[2]) : new Date(dStr);
                  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
                };

                return (
                  <div className="flex flex-col gap-4 mt-2">
                    {activeAssignment ? (
                      <div className="overflow-x-auto rounded-lg border border-border/50">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-muted/50 border-b border-border/50">
                            <tr>
                              <th className="px-3 py-2 font-black uppercase text-[9px] tracking-wider text-slate-900 dark:text-slate-100">Branch</th>
                              <th className="px-3 py-2 font-black uppercase text-[9px] tracking-wider text-slate-900 dark:text-slate-100">Position</th>
                              <th className="px-3 py-2 font-black uppercase text-[9px] tracking-wider text-slate-900 dark:text-slate-100">Start Date</th>
                              <th className="px-3 py-2 font-black uppercase text-[9px] tracking-wider text-slate-900 dark:text-slate-100">End Date</th>
                              <th className="px-3 py-2 font-black uppercase text-[9px] tracking-wider text-slate-900 dark:text-slate-100">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            <tr className="bg-emerald-500/5">
                              <td className="px-3 py-2 font-medium text-sm">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span>{activeAssignment.temp_branch || activeAssignment.location || 'N/A'}</span>
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded-full text-[8px] font-bold uppercase tracking-wider bg-purple-100 text-[#942392] dark:bg-purple-900/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 shadow-xs">
                                    (TEMPORARY BRANCH)
                                  </span>
                                </div>
                              </td>
                              <td className="px-3 py-2 font-medium text-sm">-</td>
                              <td className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300 text-sm">{fmtDate(activeAssignment.start_date)}</td>
                              <td className="px-3 py-2 font-medium text-slate-600 dark:text-slate-300 text-sm">{activeAssignment.end_date ? fmtDate(activeAssignment.end_date) : '-'}</td>
                              <td className="px-3 py-2 font-medium text-sm">
                                <span className="text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1"><div className="w-1.5 h-1.5 rounded-full bg-emerald-500"/>ACTIVE</span>
                              </td>
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-center py-6 px-4 bg-muted/20 rounded-lg border border-border/50">
                        <p className="text-sm font-bold text-foreground mb-1">No Active Temporary Assignment</p>
                        <p className="text-xs text-muted-foreground">This employee currently has no active temporary branch assignment.</p>
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
        </div>
      </div>

      {/* BOTTOM PANEL: Employee Attendance Data Table */}
      <div className="relative z-10 w-full w-full pb-8">
        <Card className="border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] overflow-hidden backdrop-blur-md ">
          {/* Header Row */}
          <CardHeader className="space-y-0 flex flex-col items-start gap-4 border-b border-border/50 bg-muted/20 pb-4">
            <div className="shrink-0">
              <CardTitle>Employee Attendance</CardTitle>
              <p className="text-xs font-bold text-foreground uppercase tracking-widest mt-1">Detailed Log Records</p>
            </div>
            
            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto md:ml-auto">
              {/* Date Filter */}
              <div className="relative w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
                {viewMode === "day" ? (
                  <CustomDatePicker
                    value={selectedDate}
                    onChange={setSelectedDate}
                    className="w-full sm:w-auto sm:min-w-[140px]"
                  />
                ) : (
                  <MonthPicker
                    monthYear={`${selectedYear}-${String(selectedMonth).padStart(2, '0')}`}
                    onSelectMonthYear={(val) => {
                      setSelectedDate(`${val}-01`);
                    }}
                    className="w-full sm:w-auto sm:min-w-[140px]"
                  />
                )}
              </div>

              {/* View Tabs */}
              <div className="flex bg-muted/40 p-1 rounded-md border border-border/40 w-[calc(50%-0.25rem)] sm:w-auto shrink-0">
                <button
                  onClick={() => setViewMode("day")}
                  className={`flex-1 sm:flex-none px-3 sm:px-4 py-1.5 text-[10px] font-black tracking-wider rounded-md transition-all uppercase ${
                    viewMode === "day" ? "bg-[#942392] text-white shadow-sm" : "text-foreground hover:text-foreground"
                  }`}
                >
                  Day
                </button>
                <button
                  onClick={() => setViewMode("month")}
                  className={`flex-1 sm:flex-none px-3 sm:px-4 py-1.5 text-[10px] font-black tracking-wider rounded-md transition-all uppercase ${
                    viewMode === "month" ? "bg-[#942392] text-white shadow-sm" : "text-foreground hover:text-foreground"
                  }`}
                >
                  Month
                </button>
              </div>

              {/* Status Filter */}
              <div className="flex flex-wrap bg-muted/40 p-1 rounded-md border border-border/40 w-full sm:w-auto gap-0.5">
                {(["ALL", "ON TIME", "LATE", "ABSENT", "ON LEAVE"] as const).map((status) => (
                  <button
                    key={status}
                    onClick={() => setStatusFilter(status)}
                    className={`flex-1 sm:flex-none px-2.5 sm:px-3 py-1.5 text-[10px] font-black tracking-wider rounded-md transition-all uppercase whitespace-nowrap ${
                      statusFilter === status
                        ? status === "ABSENT"
                          ? "bg-red-600 text-white shadow-sm"
                          : "bg-[#942392] text-white shadow-sm"
                        : "text-foreground hover:text-foreground"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
              
              {/* Export */}
              <div className="shrink-0 ml-auto sm:ml-0">
                <ExportDropdown onExportExcel={handleExportExcel} onExportCSV={handleExportCSV} onExportPDF={handleExportPDF} />
              </div>
            </div>
          </CardHeader>

          {/* Table Container */}
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <Table ref={tableRef}>
                <TableHeader className="bg-slate-100 dark:bg-slate-800">
                  <TableRow>
                    <TableHead className="py-4 pl-6">Date</TableHead>
                    <TableHead>Time In</TableHead>
                    <TableHead>Time Out</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Late</TableHead>
                    <TableHead>Distance</TableHead>
                    <TableHead className="text-right">Working Hours</TableHead>
                    <TableHead className="text-right pr-6">Rest Time</TableHead>
                    {attendanceMode === 'multi' && (
                      <TableHead>Branch</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                {initialFetch || fetchingHistory ? (
                  Array.from({ length: 5 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell className="py-4 pl-6"><Skeleton className="h-4 w-24" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-16" /></TableCell>
                      <TableCell><Skeleton className="h-5 w-28 rounded-full" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-12" /></TableCell>
                      <TableCell><Skeleton className="h-4 w-14" /></TableCell>
                      <TableCell className="text-right"><Skeleton className="h-4 w-16 ml-auto" /></TableCell>
                      <TableCell className="text-right pr-6"><Skeleton className="h-4 w-16 ml-auto" /></TableCell>
                      {attendanceMode === 'multi' && (
                        <TableCell><Skeleton className="h-5 w-16 rounded-md" /></TableCell>
                      )}
                    </TableRow>
                  ))
                ) : displayedLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={attendanceMode === 'multi' ? 9 : 8} className="py-12 text-center">
                       <Clock className="w-8 h-8 opacity-20 mx-auto mb-2" />
                       <p className="text-sm font-medium text-foreground">No logs found</p>
                    </TableCell>
                  </TableRow>
                ) : (
                  pagedLogs.map((log, index) => {
                    const logDate = new Date(log.date);
                    const dateStr = logDate.toLocaleString("en-GB", { day: '2-digit', month: 'short', year: 'numeric' });
                    
                    let statusBadge = "bg-transparent text-slate-500 border-slate-300 dark:border-slate-700";
                    let statusDot = "bg-slate-400";
                    let customStyle: React.CSSProperties | undefined = undefined;

                    const isLate = 
                      String(log.status).toUpperCase().includes("LATE") || 
                      log.status === "Present (Late)" ||
                      (log.status === "Present" && log.late && !["00:00", "--", "00h 00m", "0 Min"].includes(log.late));

                    let displayStatus = log.status;

                    if (log.status === "Pending Verification") {
                      displayStatus = "PENDING VERIFICATION";
                      statusBadge = "bg-yellow-50 text-yellow-700 border-yellow-300 dark:bg-yellow-500/15 dark:text-yellow-300 dark:border-yellow-500/40";
                      statusDot = "bg-yellow-500";
                    } else if (log.status === "Absent (Rejected)" || log.status === "Rejected") {
                      displayStatus = "ABSENT (REJECTED)";
                      statusBadge = "bg-red-50 text-red-700 border-red-300 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/40";
                      statusDot = "bg-red-500";
                    } else if (log.status === "Absent (Expired)" || log.status === "Expired") {
                      displayStatus = "ABSENT (EXPIRED)";
                      statusBadge = "bg-zinc-100 text-zinc-700 border-zinc-300 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-600";
                      statusDot = "bg-zinc-500";
                    } else if (log.status === "Present (Override)" || log.status === "Overridden") {
                      displayStatus = "PRESENT (OVERRIDE)";
                      statusBadge = "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-500/15 dark:text-blue-300 dark:border-blue-500/40";
                      statusDot = "bg-blue-500";
                    } else if (isLate) {
                      displayStatus = "PRESENT (LATE)";
                      statusBadge = "bg-yellow-50 text-yellow-700 border-yellow-300 dark:bg-yellow-500/10 dark:text-yellow-400 dark:border-yellow-500/30";
                      statusDot = "bg-yellow-500";
                    } else if (log.status === "Present" || log.status === "Present (On Time)" || log.status === "ON TIME") {
                      displayStatus = "PRESENT (ON TIME)";
                      statusBadge = "bg-green-50 text-green-700 border-green-300 dark:bg-green-500/10 dark:text-green-400 dark:border-green-500/30";
                      statusDot = "bg-green-500";
                    } else if (log.status === "Company Leave" || log.status === "Approved Leave" || log.status === "Leave" || log.status === "On Leave") {
                      displayStatus = "ON LEAVE";
                      statusBadge = "bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-500/10 dark:text-blue-400 dark:border-blue-500/30";
                      statusDot = "bg-blue-500";
                    } else if (log.status === "Holiday") {
                      displayStatus = "HOLIDAY";
                      statusBadge = "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/20";
                      statusDot = "bg-blue-500";
                    } else if (log.status === "Weekend" || log.status === "Rest Day") {
                      displayStatus = log.status.toUpperCase();
                      statusBadge = "bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/20 dark:text-slate-300";
                      statusDot = "bg-slate-400";
                    } else if (log.status === "N/A") {
                      displayStatus = "N/A";
                      statusBadge = "bg-slate-50 text-slate-400 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/20";
                      statusDot = "bg-slate-400";
                    } else if (log.status === "Absent") {
                      displayStatus = "ABSENT";
                      statusBadge = "bg-red-50 text-red-700 border-red-300 dark:bg-red-500/10 dark:text-red-400 dark:border-red-500/30";
                      statusDot = "bg-red-500";
                    } else if (log.status === "Missing Clock-Out") {
                      displayStatus = "MISSING CLOCK-OUT";
                      statusBadge = "bg-orange-50 text-orange-600 border-orange-200 dark:bg-orange-500/10 dark:border-orange-500/20";
                      statusDot = "bg-orange-500";
                    } else if (log.status === "Outstation") {
                      displayStatus = "OUTSTATION";
                      statusBadge = "bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/20";
                      statusDot = "bg-blue-500";
                    }

                    return (
                      <TableRow key={log.attendance_id || index} className="hover:bg-muted/50 transition-colors">
                        <TableCell className="py-4 pl-6 font-medium text-foreground whitespace-nowrap">{dateStr}</TableCell>
                        <TableCell className="font-medium text-foreground">
                          {log.time_in || "--"}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {log.time_out || "--"}
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span 
                              style={customStyle}
                              className={`inline-flex items-center px-2.5 py-0.5 text-[10px] tracking-wider font-black uppercase rounded-full border shadow-2xs ${statusBadge}`}
                            >
                              <span>{displayStatus}</span>
                            </span>
                            {log.half_day_leave_session && (
                              <span className="inline-flex items-center px-2 py-0.5 text-[9px] tracking-wider font-bold uppercase rounded-full border bg-purple-50 text-[#942392] border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800">
                                {log.half_day_leave_session === "HALF_PM" ? "HALF • PM" : "HALF • AM"}
                              </span>
                            )}
                            {log.attendance_id && (log.clock_in_photo_url || log.clock_out_photo_url || (log.verification_status && log.verification_status !== "Approved")) && (
                              <button
                                type="button"
                                onClick={() => setDetailsModalId(log.attendance_id)}
                                className={`px-2 py-0.5 text-[9px] font-bold uppercase rounded border transition-colors hover:opacity-80 ${getVerificationBadgeProps(log.verification_status).className}`}
                              >
                                Details
                              </button>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className={`font-medium ${
                          ["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(log.status || "")) ||
                          ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || ""))
                            ? "text-muted-foreground"
                            : log.late === "0 Min" || log.late === "00h 00m" || log.late === "00:00"
                            ? "text-[#008000]"
                            : "text-rose-600"
                        }`}>
                          {["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(log.status || "")) ||
                          ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || "")) ||
                          log.late === "00h 00m" || log.late === "00:00" || log.late === "--"
                            ? "--"
                            : log.late}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">{log.distance ? `${log.distance} m` : "--"}</TableCell>
                        <TableCell className={`font-bold text-right ${
                          ["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(log.status || "")) ||
                          ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || "")) ||
                          (!log.duration && !log.working_hours) ||
                          (log.duration || log.working_hours) === "--"
                            ? "text-muted-foreground"
                            : "text-emerald-600"
                        }`}>
                          {["Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification"].includes(String(log.status || "")) ||
                          ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || ""))
                            ? "--"
                            : (log.duration || log.working_hours || "--")}
                        </TableCell>
                        <TableCell className="font-medium text-right pr-6 whitespace-nowrap text-blue-600 dark:text-blue-400">
                          {["Absent", "Absent (Rejected)", "Absent (Expired)", "Rejected", "Expired", "Pending Verification", "Weekend", "Rest Day", "Holiday", "Leave", "On Leave", "Approved Leave", "Company Leave"].includes(String(log.status || "")) ||
                          ["Rejected", "Expired", "Pending Verification"].includes(String(log.verification_status || ""))
                            ? "--"
                            : (dailyRestByDate.get(String(log.date || '').slice(0, 10)) ?? calculateTotalRestMinutes(log))}
                        </TableCell>
                        {attendanceMode === 'multi' && (
                          <TableCell className="font-medium whitespace-nowrap">
                            {log.clock_in_location ? (
                              <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-bold rounded-md border ${
                                log.attendance_type === 'Multi-Location' && log.clock_in_location !== allowedLocations[0]
                                  ? 'bg-cyan-50 text-cyan-800 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-700'
                                  : 'bg-muted/30 text-foreground border-border'
                              }`}>
                                {log.clock_in_location}
                                {log.attendance_type === 'Multi-Location' && log.clock_in_location !== allowedLocations[0] && (
                                  <span className="text-xs font-semibold text-cyan-600 dark:text-cyan-400 uppercase">• Alt</span>
                                )}
                              </span>
                            ) : (
                              <span className="text-foreground text-xs">--</span>
                            )}
                          </TableCell>
                        )}
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
            </div>
          </CardContent>

          {/* Pagination Controls */}
          {!initialFetch && !fetchingHistory && totalRows > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3 px-4 border-t border-border/50 bg-muted/10">
              <div className="flex flex-wrap items-center gap-2 sm:gap-4 text-[10px] font-bold text-foreground uppercase tracking-widest">
                <span>TOTAL SHOWING {(page-1)*pageSize + 1} TO {Math.min(page*pageSize, totalRows)} OF {totalRows} ENTRIES</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <span>Show</span>
                  <Select 
                    value={pageSize.toString()} 
                    onValueChange={(val) => { setPageSize(Number(val)); setPage(1); }}
                  >
                    <SelectTrigger className="h-7 text-[10px] font-bold rounded border-border w-[60px]">
                      <SelectValue placeholder={pageSize.toString()}>{pageSize}</SelectValue>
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
              <div className="flex items-center justify-end sm:justify-start gap-2 shrink-0 self-end sm:self-auto">
                <button
                  onClick={() => setPage(p => Math.max(1, p - 1))}
                  disabled={page === 1}
                  className="px-3 py-1 text-[11px] font-black rounded-md border border-border bg-background hover:bg-[#942392] hover:text-white hover:border-[#942392] disabled:opacity-50 transition-colors"
                >{"<"}</button>
                <div className="text-xs sm:text-sm font-bold whitespace-nowrap px-1">{page} / {totalPages}</div>
                <button
                  onClick={() => setPage(p => Math.min(totalPages, p + 1))}
                  disabled={page === totalPages}
                  className="px-3 py-1 text-[11px] font-black rounded-md border border-border bg-background hover:bg-[#942392] hover:text-white hover:border-[#942392] disabled:opacity-50 transition-colors"
                >{">"}</button>
              </div>
            </div>
          )}

          <TableScrollTopButton entriesPerPage={pageSize} threshold={50} tableRef={tableRef} />
        </Card>
      </div>

      
      {/* Temporary History Box */}
      <div className="w-full pb-8">
        <Card className="no-card-anim border border-slate-100 dark:border-slate-700 bg-card shadow-[0_8px_30px_rgb(0,0,0,0.04)] dark:shadow-[0_8px_30px_rgb(0,0,0,0.1)] rounded-[24px] overflow-hidden backdrop-blur-md">
          <CardHeader className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-border/50 bg-muted/20 pb-4">
            <div>
              <CardTitle>Temporary History</CardTitle>
              <p className="text-xs font-bold text-foreground uppercase tracking-widest mt-1">View your temporary branch assignment history</p>
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {initialFetch || loadingTempAssignments ? (
              <div className="p-4 sm:p-6">
                <div className="overflow-x-auto rounded-lg border border-border/50">
                  <table className="w-full text-left text-xs whitespace-nowrap">
                    <thead className="bg-muted/50 border-b border-border/50">
                      <tr>
                        <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Temporary Branch</th>
                        <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Assignment Period</th>
                        <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/50">
                      {Array.from({ length: 3 }).map((_, i) => (
                        <tr key={i}>
                          <td className="px-4 py-3 text-sm"><Skeleton className="h-4 w-36" /></td>
                          <td className="px-4 py-3 text-sm"><Skeleton className="h-4 w-44" /></td>
                          <td className="px-4 py-3 text-sm"><Skeleton className="h-5 w-20 rounded-md" /></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (() => {
                const now = new Date();
                now.setHours(0,0,0,0);
                const processed = tempAssignments.map(a => {
                  const startDate = new Date(a.start_date);
                  const endDate = a.end_date ? new Date(a.end_date) : null;
                  let computed = a.status;
                  if (computed === 'Complete') computed = 'Completed';
                  else if (computed === 'Active') {
                    if (endDate && endDate < now) computed = 'Completed';
                    else if (startDate > now) computed = 'Upcoming';
                    else computed = 'Active';
                  }
                  return { ...a, computedStatus: computed };
                }).sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime());

                const fmtDate = (dStr: string) => {
                  const d = new Date(dStr);
                  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).toUpperCase();
                };

                return (
                  <div className="p-4 sm:p-6">
                    {processed.length > 0 ? (
                      <div className="overflow-x-auto rounded-lg border border-border/50">
                        <table className="w-full text-left text-xs whitespace-nowrap">
                          <thead className="bg-muted/50 border-b border-border/50">
                            <tr>
                              <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Temporary Branch</th>
                              <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Assignment Period</th>
                              <th className="px-4 py-3 font-black uppercase text-[10px] tracking-wider text-slate-900 dark:text-slate-100">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-border/50">
                            {processed.map(a => (
                              <tr key={a.id} className={a.computedStatus === 'Active' ? 'bg-emerald-500/5' : 'hover:bg-muted/10'}>
                                <td className="px-4 py-3 font-medium text-foreground text-sm">{getBranchFullName(a.temp_branch || a.location || '')}</td>
                                <td className="px-4 py-3 font-medium text-foreground text-sm">
                                  {fmtDate(a.start_date)}{a.end_date ? ' – ' + fmtDate(a.end_date) : ''}
                                </td>
                                <td className="px-4 py-3 font-semibold text-sm">
                                  {a.computedStatus === 'Active' ? (
                                    <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-xs tracking-wider font-semibold uppercase rounded-md border bg-emerald-50 text-emerald-600 border-emerald-200 dark:bg-emerald-500/10 dark:border-emerald-500/20 dark:text-emerald-400">
                                      ACTIVE
                                    </span>
                                  ) : a.computedStatus === 'Upcoming' ? (
                                    <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-xs tracking-wider font-semibold uppercase rounded-md border bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-500/10 dark:border-blue-500/20 dark:text-blue-400">
                                      UPCOMING
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center justify-center px-2.5 py-0.5 text-xs tracking-wider font-semibold uppercase rounded-md border bg-slate-50 text-slate-600 border-slate-200 dark:bg-slate-500/10 dark:border-slate-500/20 dark:text-slate-300">
                                      COMPLETED
                                    </span>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <div className="text-center py-12 text-muted-foreground flex flex-col items-center justify-center">
                        <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center mb-3">
                          <History className="w-6 h-6" />
                        </div>
                        <p className="text-sm font-semibold">No temporary assignments found</p>
                      </div>
                    )}
                  </div>
                );
            })()}
          </CardContent>
        </Card>
      </div>

      {/* Outstation Prompt Modal */}
      <Dialog open={outstationPromptOpen} onOpenChange={setOutstationPromptOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Outside Branch Area</DialogTitle>
          </DialogHeader>
          <div className="py-4 space-y-4">
            <p className="text-sm text-foreground">
              You're outside your assigned branch. Would you like to check in using Outstation Mode?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOutstationPromptOpen(false)}>Cancel</Button>
              <Button type="button" onClick={confirmOutstationMode} className="bg-[#942392] text-white hover:bg-[#942392]/90">
                Outstation Mode
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Subsidiary-Only Rayhar Staff Portal Live Camera Verification Modal */}
      <RayharCameraModal
        open={cameraModalOpen}
        onOpenChange={(next) => {
          setCameraModalOpen(next);
          if (!next) setPendingPhotoPunch(null);
        }}
        actionType={pendingPhotoPunch?.isClockOut ? "CLOCK OUT" : "CLOCK IN"}
        staffName={user?.full_name || user?.name || "Staff"}
        staffId={String(user?.user_id || user?.id || "")}
        companyName={verificationPolicy?.company_name || "Rayhar Travels"}
        branchName={pendingPhotoPunch?.branchName || user?.branch || "Branch"}
        latitude={pendingPhotoPunch?.lat}
        longitude={pendingPhotoPunch?.lng}
        submitting={loading}
        onSubmitPhoto={(photoDataUrl, deviceInfo) => {
          if (!pendingPhotoPunch) return;
          void performClockInOrOut(
            pendingPhotoPunch.employeeId,
            pendingPhotoPunch.attendanceType,
            pendingPhotoPunch.lat,
            pendingPhotoPunch.lng,
            pendingPhotoPunch.acc,
            pendingPhotoPunch.dist,
            photoDataUrl,
            deviceInfo
          );
        }}
      />

      {/* Staff Read-Only Attendance Verification Details & Audit Modal */}
      <AttendanceVerificationModal
        open={detailsModalId !== null}
        onOpenChange={(next) => { if (!next) setDetailsModalId(null); }}
        attendanceId={detailsModalId}
        canReview={false}
      />
    </div>
  );
}



