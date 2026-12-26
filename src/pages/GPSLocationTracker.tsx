import React, { useEffect, useState, useRef, useMemo, useCallback } from "react";
import { createPortal } from "react-dom";
import { MapContainer, Marker as LeafletMarker, Popup as LeafletPopup, useMap } from 'react-leaflet';
import { MapBaseLayers } from '@/components/map/MapBaseLayers';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { TablePagination } from "@/components/common/TablePagination";
import { API_BASE_URL } from "../config/api";
import { RefreshCw, MapPin, X, Info } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { getOnlineStatus, formatLastActive, ONLINE_STATUS_META } from "@/utils/onlineStatus";
import { useAuth } from "@/contexts/AuthContext";
import { useRole, normalizeRole } from "@/contexts/RoleContext";
import { useToast } from "@/hooks/use-toast";
import { escapeHtml } from "@/utils/security";
import PageActions from "@/components/layout/PageActions";

// Fix default Leaflet marker icons broken by bundlers
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

// Helper: fly-to controller inside MapContainer
function FlyToController({ center, zoom }: { center: [number, number] | null; zoom: number }) {
  const map = useMap();
  useEffect(() => {
    if (center) {
      map.setView(center, zoom, { animate: true });
    }
  }, [center, zoom, map]);
  return null;
}

// Helper: auto-fit bounds controller triggered by Refresh Map
function FitBoundsController({
  trigger,
  points,
}: {
  trigger: number;
  points: [number, number][];
}) {
  const map = useMap();
  const prevTrigger = useRef(trigger);
  useEffect(() => {
    if (trigger > 0 && trigger !== prevTrigger.current) {
      prevTrigger.current = trigger;
      if (points.length === 1) {
        map.flyTo(points[0], 16, { duration: 0.6 });
      } else if (points.length > 1) {
        const bounds = L.latLngBounds(points);
        map.fitBounds(bounds, { padding: [50, 50], maxZoom: 16, animate: true });
      }
    }
  }, [trigger, points, map]);
  return null;
}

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

type Employee = {
  user_id: string;
  full_name?: string;
  branch?: string;
  department?: string;
};

type EmpLocation = {
  user_id: string;
  full_name?: string;
  branch?: string;
  lat?: number | null;
  lng?: number | null;
  accuracy?: number | null;
  last_updated?: string | null; // ISO
  locationName?: string | null;
  department?: string | null;
  distance?: number | null;
  is_outstation?: boolean;
  clock_in?: string | null;
  last_active_at?: string | null;
  is_signed_out?: boolean;
};

const getMarkerHTML = (loc: EmpLocation, isSelected: boolean) => {
  const isOnline = !!(loc.lat && loc.lng);
  const statusColor = isSelected ? 'bg-amber-500' : (isOnline ? 'bg-emerald-500' : 'bg-rose-500');
  const name = (loc.full_name || loc.user_id || "U").trim();
  const avatarText = (name || "U").substring(0, 2).toUpperCase();
  const timeText = loc.last_updated ? new Date(loc.last_updated).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'}) : 'Unknown';
  
  return (
    <div className="flex flex-col items-center justify-end w-full h-full group pb-1 cursor-pointer">
      <div className={`bg-card rounded-full shadow-lg p-1 pr-3 flex items-center gap-2 border ${isSelected ? 'border-amber-500 ring-2 ring-amber-500/20' : 'border-border'} transition-all hover:scale-105 z-10`}>
        <div className="w-8 h-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold text-foreground relative">
           {avatarText}
           <div className={`absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full ${statusColor} border-2 border-card`}></div>
        </div>
        <div className="flex flex-col">
          <span className="text-xs font-bold whitespace-nowrap text-foreground leading-none">{name}</span>
          <span className="text-[10px] text-muted-foreground whitespace-nowrap mt-1 leading-none">Updated {timeText}</span>
        </div>
      </div>
      <div className={`w-0.5 h-6 ${isSelected ? 'bg-amber-500' : 'bg-emerald-500/50'} z-0 -mt-1`}></div>
      <div className={`w-3 h-3 rounded-full ${statusColor} border-[2.5px] border-white shadow-sm shadow-black/20 z-10 -mt-1 relative`}>
      </div>
    </div>
  );
};

function getDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371e3;
  const p1 = lat1 * Math.PI/180;
  const p2 = lat2 * Math.PI/180;
  const dp = (lat2-lat1) * Math.PI/180;
  const dl = (lon2-lon1) * Math.PI/180;
  const a = Math.sin(dp/2) * Math.sin(dp/2) + Math.cos(p1) * Math.cos(p2) * Math.sin(dl/2) * Math.sin(dl/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return Math.round(R * c);
}

export default function GPSLocationTracker() {
  const { user } = useAuth();
  const { role } = useRole();
  const { toast } = useToast();

  const haversineDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371e3; // metres
    const p1 = lat1 * Math.PI/180;
    const p2 = lat2 * Math.PI/180;
    const dp = (lat2-lat1) * Math.PI/180;
    const dl = (lon2-lon1) * Math.PI/180;

    const a = Math.sin(dp/2) * Math.sin(dp/2) +
              Math.cos(p1) * Math.cos(p2) *
              Math.sin(dl/2) * Math.sin(dl/2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

    return R * c;
  };

  const [employees, setEmployees] = useState<Employee[]>([]);
  const [locations, setLocations] = useState<Record<string, EmpLocation>>({});
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [branchFilter, setBranchFilter] = useState<string>("All");
  const [statusFilter, setStatusFilter] = useState<string>("All");
  const [selected, setSelected] = useState<string | null>(null);
  const [activeCluster, setActiveCluster] = useState<EmpLocation[] | null>(null);
  // Leaflet fly-to: [lat, lng] | null
  const [flyToCenter, setFlyToCenter] = useState<[number, number] | null>(null);
  const [flyToZoom, setFlyToZoom] = useState(15);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());
  const [refreshingMap, setRefreshingMap] = useState(false);
  const [refreshCooldown, setRefreshCooldown] = useState(0);
  const [fitBoundsTrigger, setFitBoundsTrigger] = useState(0);

  // Automatic 30s status aging tick (Online -> Idle -> Offline without waiting for SSE)
  useEffect(() => {
    const tick = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(tick);
  }, []);

  // 10-second Refresh Map cooldown countdown
  useEffect(() => {
    if (refreshCooldown <= 0) return;
    const t = setInterval(() => {
      setRefreshCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [refreshCooldown > 0]);
  
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const tableRef = useRef<HTMLTableElement>(null);


  // Admin alerts (arrival/departure/breach) - hoisted before useEffect
  const [alerts, setAlerts] = useState<any[]>([]);
  const pushAlert = (a: any) => setAlerts((s) => [{ ...a }, ...s].slice(0, 20));
  const dismissAlert = (id: string) => setAlerts((s) => s.filter((x) => x.id !== id));

  useEffect(() => {
    void fetchData();
    const iv = setInterval(() => void fetchData(), 15000);

    // Subscribe to dedicated employee-locations SSE stream for direct location payloads and events
    try {
      const normRole = normalizeRole(role || user?.role);
      const userBranch = user?.branch || "";
      const userDepartment = user?.department || "";
      let streamParams = `?role=${encodeURIComponent(normRole)}`;
      if (normRole === "branch_leader" && userBranch) {
        streamParams += `&branch=${encodeURIComponent(userBranch)}`;
      } else if (normRole === "head_of_department" && userDepartment) {
        streamParams += `&department=${encodeURIComponent(userDepartment)}`;
      }
      const es = new EventSource(`${API_BASE_URL}/api/employee-locations/stream${streamParams}`);
      es.onmessage = (ev) => {
        try {
          const payload = JSON.parse(ev.data || "{}");
          if (!payload) return;
          if (payload.type === 'employee-locations' && Array.isArray(payload.locations)) {
            const list: Employee[] = [];
            const locMap: Record<string, any> = Object.create(null);
            payload.locations.forEach((r: any) => {
              const userId = r.user_id || r.userId || r.id;
              // Only include employees who have clocked in today
              if (userId && (r.clock_in || r.last_updated)) {
                locMap[userId] = {
                  user_id: userId,
                  full_name: r.full_name || r.fullName || null,
                  branch: r.branch || null,
                  lat: r.latitude != null ? Number(r.latitude) : null,
                  lng: r.longitude != null ? Number(r.longitude) : null,
                  accuracy: r.accuracy != null ? Number(r.accuracy) : null,
                  last_updated: r.last_updated ? new Date(r.last_updated).toISOString() : (r.lastUpdated ? new Date(r.lastUpdated).toISOString() : null),
                  locationName: r.location || null,
                  department: r.department || null,
                  distance: r.distance != null ? Number(r.distance) : null,
                  is_outstation: !!r.is_outstation,
                  clock_in: r.clock_in ? new Date(r.clock_in).toISOString() : null,
                  last_active_at: r.last_active_at ? new Date(r.last_active_at).toISOString() : null,
                  is_signed_out: !!r.is_signed_out,
                };
                list.push({ user_id: userId, full_name: r.full_name || r.fullName || "", branch: r.branch || "", department: r.department || "" });
              }
            });
            setEmployees(list);
            setLocations(locMap);
            setNowTick(Date.now());
            return;
          }

          // Real-time user activity status transition (Online <-> Offline)
          if (payload.type === 'user-activity' && payload.userId) {
            setLocations((prev) => {
              const existing = prev[payload.userId];
              if (!existing) return prev;
              return {
                ...prev,
                [payload.userId]: {
                  ...existing,
                  last_active_at: payload.last_active_at
                    ? new Date(payload.last_active_at).toISOString()
                    : existing.last_active_at,
                  is_signed_out: !!payload.is_signed_out,
                },
              };
            });
            setNowTick(Date.now());
            return;
          }

          // Other event types (arrivals, breaches) - show admin alerts
          if (payload.type === 'outstation-arrival' || payload.type === 'outstation' || payload.type === 'location-update') {
            // push alert
            pushAlert({ id: String(Date.now()), type: payload.type, userId: payload.userId || payload.user_id, arrived: payload.arrived, distance_m: payload.distance_m, radius_m: payload.radius_m, ts: new Date().toISOString() });
          }
        } catch (e) {
          console.error('SSE parse error', e);
        }
      };
      es.onerror = (e) => {
        console.error('Employee-locations SSE error', e);
        try { es.close(); } catch (e) {}
      };

      return () => {
        clearInterval(iv);
        try { es.close(); } catch (e) {}
      };
    } catch (e) {
      return () => clearInterval(iv);
    }
  }, [role, user?.branch, user?.department]);

  const fetchData = async (showToast = false) => {
    setLoading(true);
    try {
      // Use aggregated endpoint to fetch all locations at once
            const normRole = normalizeRole(role || user?.role);
      const userBranch = user?.branch || "";
      const userDepartment = user?.department || "";
      let queryParams = `?role=${encodeURIComponent(normRole)}`;
      if (normRole === "branch_leader" && userBranch) {
        queryParams += `&branch=${encodeURIComponent(userBranch)}`;
      } else if (normRole === "head_of_department" && userDepartment) {
        queryParams += `&department=${encodeURIComponent(userDepartment)}`;
      }
      
      const res = await fetch(`${API_BASE_URL}/api/employee-locations${queryParams}`, { cache: 'no-store' });
      const j = await res.json();
      const list: Employee[] = [];
      const locMap: Record<string, any> = Object.create(null);
      if (j && j.success && Array.isArray(j.locations)) {
        j.locations.forEach((r: any) => {
          const userId = r.user_id || r.userId || r.id;
          // Only include employees who have clocked in today
          if (userId && (r.clock_in || r.last_updated)) {
            locMap[userId] = {
              user_id: userId,
              full_name: r.full_name || r.fullName || null,
              branch: r.branch || null,
              lat: r.latitude != null ? Number(r.latitude) : null,
              lng: r.longitude != null ? Number(r.longitude) : null,
              accuracy: r.accuracy != null ? Number(r.accuracy) : null,
              last_updated: r.last_updated ? new Date(r.last_updated).toISOString() : (r.lastUpdated ? new Date(r.lastUpdated).toISOString() : null),
              locationName: r.location || null,
              department: r.department || null,
              distance: r.distance != null ? Number(r.distance) : null,
              is_outstation: !!r.is_outstation,
              clock_in: r.clock_in ? new Date(r.clock_in).toISOString() : null,
              last_active_at: r.last_active_at ? new Date(r.last_active_at).toISOString() : null,
              is_signed_out: !!r.is_signed_out,
            };
            list.push({ user_id: userId, full_name: r.full_name || r.fullName || "", branch: r.branch || "", department: r.department || "" });
          }
        });
      }
      setEmployees(list);
      setLocations(locMap);
      setNowTick(Date.now());

      if (showToast) {
        toast({ title: "Location Updated", description: "Locations for all users have been updated successfully." });
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  };

  const handleRefreshMap = async () => {
    if (refreshingMap || refreshCooldown > 0) return;
    setRefreshingMap(true);
    setRefreshCooldown(10);
    try {
      // Request online staff with granted geolocation permission to post fresh coordinates
      fetch(`${API_BASE_URL}/api/employee-locations/request-refresh`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      }).catch(() => {});

      await fetchData(true);
      setSelected(null);
      setActiveCluster(null);
      setNowTick(Date.now());
      setFitBoundsTrigger((n) => n + 1);
    } finally {
      setRefreshingMap(false);
    }
  };

  const visibleEmployees = useMemo(() => {
    // Only show employees who have clocked in today
    const clockedInStaff = employees.filter((e) => {
      const loc = locations[e.user_id];
      if (!loc) return false;
      if (loc.clock_in) return true;
      if (loc.last_updated) {
        const updatedDate = new Date(loc.last_updated);
        const now = new Date();
        return (
          updatedDate.getFullYear() === now.getFullYear() &&
          updatedDate.getMonth() === now.getMonth() &&
          updatedDate.getDate() === now.getDate()
        );
      }
      return false;
    });

    let list = clockedInStaff;
    const currentUserId = user?.user_id || user?.id;
    const normRole = normalizeRole(role || user?.role);
    const userBranch = (user?.branch || "").trim().toLowerCase();
    const userDept = (user?.department || "").trim().toLowerCase();

    // HR Admin, Managing Director, and Operation Manager see all staff
    if (normRole === 'hr_admin' || normRole === 'managing_director' || normRole === 'operation_manager') {
      return list;
    }
    // Branch Leader can see own branch staff only
    if (normRole === 'branch_leader') {
      return list.filter(e => (e.branch || '').trim().toLowerCase() === userBranch);
    }
    // Head of Department (HOD) can see own department staff only
    if (normRole === 'head_of_department') {
      return list.filter(e => (e.department || '').trim().toLowerCase() === userDept);
    }
    // Standard employee: see self only
    return list.filter(e => e.user_id === currentUserId);
  }, [employees, locations, role, user]);

  const branches = useMemo(() => {
    const set = new Set<string>();
    visibleEmployees.forEach((e) => set.add(e.branch || "Unknown"));
    return ["All", ...Array.from(set).sort((a, b) => {
      if (a === "Rayhar HQ" || a === "HQ") return -1;
      if (b === "Rayhar HQ" || b === "HQ") return 1;
      return a.localeCompare(b);
    })];
  }, [visibleEmployees]);

  const filtered = useMemo(() => {
    let result = visibleEmployees
      .filter((e) => (branchFilter === "All" ? true : (e.branch || "") === branchFilter))
      .filter((e) => (query ? (e.full_name || "").toLowerCase().includes(query.toLowerCase()) : true))
      .filter((e) => {
        if (statusFilter === "All") return true;
        const loc = locations[e.user_id];
        if (statusFilter === "Outstation") {
          return !!loc?.is_outstation;
        }
        const status = getOnlineStatus(loc?.last_active_at, loc?.is_signed_out, nowTick);
        if (statusFilter === "Online") return status === "online";
        if (statusFilter === "Idle") return status === "idle";
        if (statusFilter === "Offline") return status === "offline";
        return true;
      });
      
    return result.sort((a, b) => {
      const locA = locations[a.user_id];
      const locB = locations[b.user_id];
      const timeA = locA?.last_updated ? new Date(locA.last_updated).getTime() : 0;
      const timeB = locB?.last_updated ? new Date(locB.last_updated).getTime() : 0;
      return timeB - timeA;
    });
  }, [visibleEmployees, branchFilter, query, statusFilter, locations, nowTick]);

  const indexOfLastItem = currentPage * pageSize;
  const indexOfFirstItem = indexOfLastItem - pageSize;
  const currentItems = filtered.slice(indexOfFirstItem, indexOfLastItem);

  const validGroups = useMemo(() => {
    const groups: Record<string, any> = Object.create(null);
    filtered.forEach((emp) => {
      const loc = locations[emp.user_id];
      if (!loc || loc.lat == null || loc.lng == null) return;
      const lat = Number(loc.lat);
      const lng = Number(loc.lng);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      // Break out the selected employee into their own marker so they render on top
      const key = emp.user_id === selected ? `selected-${emp.user_id}` : `${lat.toFixed(5)},${lng.toFixed(5)}`;
      if (!groups[key]) groups[key] = [];
      groups[key].push(loc);
    });
    return Object.values(groups);
  }, [filtered, locations, selected]);

  const validPoints = useMemo<[number, number][]>(() => {
    const pts: [number, number][] = [];
    validGroups.forEach((group) => {
      const first = group[0];
      if (!first) return;
      const lat = Number(first.lat);
      const lng = Number(first.lng);
      if (Number.isFinite(lat) && Number.isFinite(lng)) {
        pts.push([lat, lng]);
      }
    });
    return pts;
  }, [validGroups]);

  // Auto-focus on active employee location when data loads
  const hasAutoCentered = useRef(false);
  useEffect(() => {
    if (hasAutoCentered.current) return;
    const currentUserId = user?.user_id || user?.id;
    const myLoc = currentUserId ? locations[currentUserId] : null;
    const targetLoc = (myLoc && myLoc.lat != null && myLoc.lng != null && !isNaN(Number(myLoc.lat)) && !isNaN(Number(myLoc.lng)))
      ? myLoc
      : Object.values(locations).find(l => l.lat != null && l.lng != null && !isNaN(Number(l.lat)) && !isNaN(Number(l.lng)));

    if (targetLoc && targetLoc.lat != null && targetLoc.lng != null) {
      setFlyToCenter([Number(targetLoc.lat), Number(targetLoc.lng)]);
      setFlyToZoom(15);
      hasAutoCentered.current = true;
    }
  }, [locations, user]);

  const focusOn = (empId: string) => {
    const loc = locations[empId];
    if (!loc || loc.lat == null || loc.lng == null || isNaN(Number(loc.lat)) || isNaN(Number(loc.lng))) {
      toast({ title: "No Location Data", description: "This employee hasn't submitted their GPS location yet or it is invalid.", variant: "default" });
      return;
    }
    setFlyToCenter([Number(loc.lat), Number(loc.lng)]);
    setFlyToZoom(16);
    setSelected(empId);
  };


  // Location history modal - with full pagination (Load More)
  const [historyFor, setHistoryFor] = useState<string | null>(null);
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyCurrentPage, setHistoryCurrentPage] = useState(1);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const HISTORY_LIMIT = 50;

  const [apiBranches, setApiBranches] = useState<any[]>([]);
  const fetchApiBranches = useCallback(() => {
    fetch(`${API_BASE_URL}/api/branches`).then(r => r.json()).then(j => {
      if (j.success && j.branches) setApiBranches(j.branches);
    }).catch(() => {});
  }, []);

  useEffect(() => {
    fetchApiBranches();
    window.addEventListener('app:refresh', fetchApiBranches);
    window.addEventListener('rayhar_branches_updated', fetchApiBranches);
    return () => {
      window.removeEventListener('app:refresh', fetchApiBranches);
      window.removeEventListener('rayhar_branches_updated', fetchApiBranches);
    };
  }, [fetchApiBranches]);

  const branchMap = useMemo(() => {
    const map: Record<string, string> = { ...BRANCH_NAMES };
    apiBranches.forEach((b: any) => {
      if (b.code) map[b.code] = b.name;
    });
    return map;
  }, [apiBranches]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && historyFor) {
        closeHistory();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [historyFor]);

  const openHistory = async (userId: string) => {
    setHistoryFor(userId);
    setHistoryLoading(true);
    setHistory([]);
    setHistoryCurrentPage(1);
    setHistoryTotal(0);
    setHistoryHasMore(false);
    try {
      const res = await fetch(`${API_BASE_URL}/api/employee-location-history?userId=${encodeURIComponent(userId)}&page=1&limit=${HISTORY_LIMIT}`);
      const j = await res.json();
      if (j && j.success) {
        setHistory(j.history || []);
        setHistoryTotal(j.total || 0);
        setHistoryHasMore(j.hasMore || false);
        setHistoryCurrentPage(1);
        setReplayIndex(0);
        setReplayPlaying(false);
      }
    } catch (e) { setHistory([]); }
    setHistoryLoading(false);
  };

  const loadMoreHistory = async () => {
    if (!historyFor || historyLoadingMore || !historyHasMore) return;
    setHistoryLoadingMore(true);
    const nextPage = historyCurrentPage + 1;
    try {
      const res = await fetch(`${API_BASE_URL}/api/employee-location-history?userId=${encodeURIComponent(historyFor)}&page=${nextPage}&limit=${HISTORY_LIMIT}`);
      const j = await res.json();
      if (j && j.success) {
        setHistory(prev => [...prev, ...(j.history || [])]);
        setHistoryTotal(j.total || 0);
        setHistoryHasMore(j.hasMore || false);
        setHistoryCurrentPage(nextPage);
      }
    } catch (e) {}
    setHistoryLoadingMore(false);
  };

  const closeHistory = () => { setHistoryFor(null); setHistory([]); setHistoryTotal(0); setHistoryHasMore(false); };

  // Replay state for history modal
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [replaySpeed, setReplaySpeed] = useState(1);
  const replayTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!replayPlaying) {
      if (replayTimerRef.current) { clearInterval(replayTimerRef.current); replayTimerRef.current = null; }
      return;
    }
    if (history.length === 0) return;
    const intervalMs = Math.max(250, Math.round(1000 / replaySpeed));
    replayTimerRef.current = window.setInterval(() => {
      setReplayIndex((idx) => {
        if (idx >= history.length - 1) {
          setReplayPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, intervalMs) as unknown as number;
    return () => { if (replayTimerRef.current) { clearInterval(replayTimerRef.current); replayTimerRef.current = null; } };
  }, [replayPlaying, replaySpeed, history]);

  const statusDot = (last_iso?: string | null) => {
    if (!last_iso) return "🔴";
    const diff = Date.now() - new Date(last_iso).getTime();
    const mins = diff / 1000 / 60;
    if (mins <= 10) return "🟢";
    if (mins <= 240) return "🟡";
    return "🔴";
  };

  return (
    <>
      <div className="space-y-4">
        <PageActions>
          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative w-full sm:w-48 shrink-0">
              <Input placeholder="Search Employee..." value={query} onChange={(e) => { setQuery(e.target.value); setCurrentPage(1); }} className="w-full h-9 pr-8 text-xs" />
              {query && (
                <button 
                  onClick={() => { setQuery(''); setCurrentPage(1); }} 
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <Select value={branchFilter} onValueChange={(v) => { setBranchFilter(v); setCurrentPage(1); }}>
              <SelectTrigger className="flex-1 min-w-[130px] sm:flex-none sm:w-52 h-9 text-xs shrink-0">
                <SelectValue placeholder="Branch">
                  {branchFilter === "All"
                    ? "All Branches"
                    : ((branchMap[branchFilter] || BRANCH_NAMES[branchFilter]) ? `${branchFilter} - ${toProperCase(branchMap[branchFilter] || BRANCH_NAMES[branchFilter])}` : branchFilter)}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {branches.map((b) => (
                  <SelectItem key={b} value={b}>
                    {b === "All" ? "All Branches" : ((branchMap[b] || BRANCH_NAMES[b]) ? `${b} - ${toProperCase(branchMap[b] || BRANCH_NAMES[b])}` : b)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              size="sm"
              className="h-9 shrink-0"
              disabled={refreshingMap || refreshCooldown > 0}
              onClick={() => void handleRefreshMap()}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${refreshingMap ? 'animate-spin' : ''}`} />
              {refreshingMap
                ? 'Refreshing...'
                : refreshCooldown > 0
                  ? `Refresh Map (${refreshCooldown}s)`
                  : 'Refresh Map'}
            </Button>
          </div>
        </PageActions>
      </div>

      <div className="flex flex-col gap-4">
        <div className="h-[520px] rounded-lg overflow-hidden border border-border" style={{ zIndex: 0 }}>
          <MapContainer
            center={[4.2248, 103.4194]}
            zoom={7}
            style={{ width: "100%", height: "100%" }}
            scrollWheelZoom={true}
          >
            <MapBaseLayers />

            <FlyToController center={flyToCenter} zoom={flyToZoom} />
            <FitBoundsController trigger={fitBoundsTrigger} points={validPoints} />

            {validGroups.map((group) => {
              const first = group[0];
              if (!first) return null;
              const lat = Number(first.lat);
              const lng = Number(first.lng);
              if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;

              const isSelected = group.some((l) => selected === l.user_id);
              const onlineStatus = getOnlineStatus(first.last_active_at, first.is_signed_out, nowTick);
              const statusMeta = ONLINE_STATUS_META[onlineStatus];
              const groupKey = `marker-${group.map(g => g.user_id).sort().join('-')}`;
              const rawName = (first.full_name || first.user_id || "U").trim();
              const name = escapeHtml(rawName);
              const avatarText = escapeHtml((rawName || "U").substring(0, 2).toUpperCase());
              const timeText = escapeHtml(
                first.last_active_at
                  ? `Active ${new Date(first.last_active_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                  : first.last_updated
                    ? `GPS ${new Date(first.last_updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
                    : 'No activity'
              );
              const dotColor = statusMeta.color;
              const borderColor = isSelected ? '#942392' : 'hsl(var(--border))';
              const isCluster = group.length > 1;
              const badgeText = isCluster ? `+${group.length}` : avatarText;
              const titleText = isCluster ? `${group.length} Employees` : name;
              const subtitleText = isCluster ? 'Click to view' : `${statusMeta.label} · ${timeText}`;
              const selectedOutline = isSelected ? ';outline:3px solid rgba(148,35,146,0.28)' : '';

              const markerHtml = `<div style="transform: translate(-50%, -100%); display:flex;flex-direction:column;align-items:center;cursor:pointer">
                  <div style="background:hsl(var(--card));color:hsl(var(--card-foreground));border-radius:9999px;padding:4px 12px 4px 4px;display:flex;align-items:center;gap:8px;border:2px solid ${borderColor};box-shadow:0 2px 8px rgba(0,0,0,0.22)${selectedOutline}">
                    <div style="width:32px;height:32px;border-radius:50%;background:hsl(var(--muted));color:hsl(var(--foreground));display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;position:relative">
                      ${badgeText}
                      <div style="position:absolute;bottom:0;right:0;width:10px;height:10px;border-radius:50%;background:${dotColor};border:2px solid hsl(var(--card))"></div>
                    </div>
                    <div style="display:flex;flex-direction:column">
                      <span style="font-size:11px;font-weight:700;color:hsl(var(--card-foreground));white-space:nowrap">${titleText}</span>
                      <span style="font-size:10px;color:hsl(var(--muted-foreground));white-space:nowrap">${subtitleText}</span>
                    </div>
                  </div>
                  <div style="width:2px;height:20px;background:${dotColor};opacity:0.5"></div>
                  <div style="width:12px;height:12px;border-radius:50%;background:${dotColor};border:2.5px solid white;box-shadow:0 1px 4px rgba(0,0,0,0.2)"></div>
                </div>`;

              const icon = L.divIcon({
                html: markerHtml,
                className: '',
                iconSize: [0, 0],
                iconAnchor: [0, 0],
              });

              return (
                <LeafletMarker
                  key={groupKey}
                  position={[lat, lng]}
                  icon={icon}
                  zIndexOffset={isSelected ? 1000 : (group.length > 1 ? 500 : 1)}
                  eventHandlers={{
                    click: () => {
                      if (group.length === 1) {
                        focusOn(first.user_id);
                      } else {
                        setActiveCluster(group);
                      }
                    }
                  }}
                >
                  {group.length === 1 && (
                    <LeafletPopup offset={[0, -60]}>
                      <div style={{ minWidth: 190 }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{rawName}</div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4, fontSize: 12, fontWeight: 600 }}>
                          <span>{statusMeta.emoji}</span>
                          <span>{statusMeta.label}</span>
                        </div>
                        <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', marginTop: 3 }}>
                          Last Active: {formatLastActive(first.last_active_at)}
                        </div>
                        <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', marginTop: 2 }}>
                          Branch: {first.branch || '-'}
                        </div>
                        {first.last_updated && (
                          <div style={{ fontSize: 11, color: 'hsl(var(--muted-foreground))', marginTop: 2 }}>
                            Last GPS Update: {new Date(first.last_updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </div>
                    </LeafletPopup>
                  )}
                </LeafletMarker>
              );
            })}

            {activeCluster && activeCluster.length > 0 && Number.isFinite(Number(activeCluster[0].lat)) && Number.isFinite(Number(activeCluster[0].lng)) && (
              <LeafletMarker
                key={`active-cluster-popup-${activeCluster[0].user_id}`}
                position={[Number(activeCluster[0].lat), Number(activeCluster[0].lng)]}
                icon={L.divIcon({ html: '', className: '', iconSize: [0, 0] })}
                ref={(r) => { if (r) setTimeout(() => r.openPopup(), 10); }}
              >
                <LeafletPopup
                  offset={[0, -60]}
                  eventHandlers={{ remove: () => setActiveCluster(null) }}
                  autoClose={false}
                  closeOnClick={false}
                >
                  <div style={{ minWidth: 220, maxHeight: 200, overflowY: 'auto' }}>
                    <div style={{ fontWeight: 700, fontSize: 12, borderBottom: '1px solid hsl(var(--border))', paddingBottom: 6, marginBottom: 6 }}>
                      Employees at this location ({activeCluster.length})
                    </div>
                    {activeCluster.map((emp) => (
                      <div
                        key={emp.user_id}
                        onClick={() => { focusOn(emp.user_id); setActiveCluster(null); }}
                        style={{ display: 'flex', justifyContent: 'space-between', padding: '4px 6px', borderRadius: 6, cursor: 'pointer', fontSize: 11 }}
                        onMouseOver={e => (e.currentTarget.style.background = 'hsl(var(--muted))')}
                        onMouseOut={e => (e.currentTarget.style.background = '')}
                      >
                        <div>
                          <div style={{ fontWeight: 600 }}>{emp.full_name || emp.user_id}</div>
                          <div style={{ color: 'hsl(var(--muted-foreground))' }}>{emp.branch || 'No branch'}</div>
                        </div>
                        <div style={{ color: 'hsl(var(--muted-foreground))', alignSelf: 'center' }}>
                          {emp.last_updated ? new Date(emp.last_updated).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                </LeafletPopup>
              </LeafletMarker>
            )}
          </MapContainer>
        </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="shrink-0">
                <h3 className="text-sm font-bold">Employee List</h3>
                <p className="text-xs text-foreground">Showing {filtered.length} clocked-in {filtered.length === 1 ? 'employee' : 'employees'}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto sm:ml-auto">
                <div className="relative w-full sm:w-48 shrink-0">
                  <Input
                    placeholder="Search by name..."
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    className="w-full h-8 pr-8 text-xs"
                  />
                  {query && (
                    <button 
                      onClick={() => setQuery('')} 
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-foreground/40 hover:text-foreground z-10 transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                {branches.length > 1 && (
                  <Select value={branchFilter} onValueChange={setBranchFilter}>
                    <SelectTrigger className="w-[calc(50%-0.25rem)] sm:w-44 shrink-0 h-8 text-xs">
                      <SelectValue placeholder="Branch" />
                    </SelectTrigger>
                    <SelectContent>
                      {branches.map((b) => (
                        <SelectItem key={b} value={b} className="text-xs">
                          {b === "All" ? "All Branches" : ((branchMap[b] || BRANCH_NAMES[b]) ? `${b} - ${toProperCase(branchMap[b] || BRANCH_NAMES[b])}` : b)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setCurrentPage(1); }}>
                  <SelectTrigger className="flex-1 min-w-[110px] sm:flex-none sm:w-32 shrink-0 h-8 text-xs">
                    <SelectValue placeholder="Status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="All" className="text-xs">All Status</SelectItem>
                    <SelectItem value="Online" className="text-xs">Online</SelectItem>
                    <SelectItem value="Idle" className="text-xs">Idle</SelectItem>
                    <SelectItem value="Offline" className="text-xs">Offline</SelectItem>
                    <SelectItem value="Outstation" className="text-xs">Outstation</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="border rounded-lg [&>div]:max-h-[600px] [&>div]:overflow-auto">
            <Table ref={tableRef}>
              <TableHeader className="sticky top-0 bg-card z-10 shadow-sm border-b">
                <TableRow>
                  <TableHead>Employee</TableHead>
                  <TableHead>Branch</TableHead>
                  <TableHead>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <span className="inline-flex items-center gap-1 cursor-help">
                          Online Status
                          <Info className="w-3.5 h-3.5 text-muted-foreground" />
                        </span>
                      </TooltipTrigger>
                      <TooltipContent side="top" className="max-w-xs text-xs">
                        Shows user&apos;s current website activity status and latest active time.
                      </TooltipContent>
                    </Tooltip>
                  </TableHead>
                  <TableHead>Last GPS Update</TableHead>
                  <TableHead>Distance</TableHead>
                  <TableHead>Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {currentItems.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="text-center py-8 text-muted-foreground text-sm">
                      No employees have clocked in yet today.
                    </TableCell>
                  </TableRow>
                ) : (
                  currentItems.map((e) => {
                  const loc = locations[e.user_id];
                  const onlineStatus = getOnlineStatus(loc?.last_active_at, loc?.is_signed_out, nowTick);
                  const statusMeta = ONLINE_STATUS_META[onlineStatus];
                  const lastActiveText = formatLastActive(loc?.last_active_at);
                  return (
                    <TableRow key={e.user_id} className="hover:bg-muted/50">
                      <TableCell className="font-semibold">{e.full_name || e.user_id}</TableCell>
                      <TableCell>{e.branch}</TableCell>
                      <TableCell>
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusMeta.textClass}`}>
                              <span className={`w-2 h-2 rounded-full ${statusMeta.dotClass}`} />
                              {statusMeta.label}
                            </span>
                            {loc?.is_outstation && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 dark:bg-pink-500/20 dark:text-pink-300 text-[10px] font-bold border border-pink-200 dark:border-pink-500/30">
                                <span className="w-1.5 h-1.5 rounded-full bg-pink-500" />
                                Outstation
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-muted-foreground">
                            {loc?.last_active_at ? `Last Active: ${lastActiveText}` : lastActiveText}
                          </span>
                        </div>
                      </TableCell>
                      <TableCell>{loc?.last_updated ? new Date(loc.last_updated).toLocaleString() : "-"}</TableCell>
                      <TableCell>{loc?.distance != null ? `${Math.round(loc.distance)}m` : "-"}</TableCell>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <Button onClick={() => focusOn(e.user_id)} variant={selected === e.user_id ? "secondary" : "ghost"}>
                            <MapPin className="w-4 h-4 mr-2" /> View
                          </Button>
                          <Button onClick={() => openHistory(e.user_id)} variant="outline">History</Button>
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
              </TableBody>
            </Table>
          </div>
          <TablePagination
            currentPage={currentPage}
            totalItems={filtered.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
            tableRef={tableRef}
            scrollTopThreshold={30}
          />
        </div>
      </div>
    {historyFor && createPortal(
        <div className="fixed inset-0 z-[9999] backdrop-blur-sm flex items-center justify-center bg-black/40 p-4" onClick={(e) => { if (e.target === e.currentTarget) closeHistory(); }}>
          <div className="w-full max-w-5xl bg-card rounded-lg p-6 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h3 className="text-lg font-bold uppercase">Location History - {employees.find(e => e.user_id === historyFor)?.full_name || historyFor}</h3>
                {!historyLoading && historyTotal > 0 && (
                  <p className="text-xs text-muted-foreground mt-0.5">{historyTotal.toLocaleString()} total records</p>
                )}
              </div>
              <Button onClick={closeHistory} variant="ghost" size="sm">Close</Button>
            </div>
            <div className="flex-1 border border-border rounded-lg flex flex-col overflow-hidden relative">
              <div className="flex-1 overflow-auto" id="location-history-scroll">
                <Table>
                  <TableHeader className="sticky top-0 bg-card z-10 shadow-sm border-b">
                    <TableRow>
                      <TableHead>Date &amp; Time</TableHead>
                      <TableHead>Coordinate (Latitude&Longitude)</TableHead>
                      <TableHead>Branch</TableHead>
                      <TableHead>Distance from Branch</TableHead>
                      <TableHead>Location Status</TableHead>
                      <TableHead>Attendance Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historyLoading ? (
                      Array.from({ length: 5 }).map((_, idx) => (
                        <TableRow key={idx}>
                          <TableCell><Skeleton className="h-4 w-32 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-3.5 w-28 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-3.5 w-16 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-3.5 w-20 rounded" /></TableCell>
                          <TableCell><Skeleton className="h-5 w-20 rounded-full" /></TableCell>
                          <TableCell><Skeleton className="h-5 w-24 rounded-full" /></TableCell>
                        </TableRow>
                      ))
                    ) : history.length === 0 ? (
                      <TableRow><TableCell colSpan={6} className="text-center py-8 text-muted-foreground">No history found</TableCell></TableRow>
                    ) : (
                      history.map((h, i) => {
                        const emp = employees.find(e => e.user_id === historyFor);
                        const branchName = h.branch || emp?.branch || "HQ";
                        const distance: number | null = h.distance ?? null;
                        const radius = apiBranches.find((b: any) => b.name === branchName || b.code === branchName)?.radius || 100;
                        const isOffSite = distance !== null && distance > radius;
                        const isNoGPS = Number(h.lat) === 0 && Number(h.lng) === 0;

                        return (
                          <TableRow key={`${h.timestamp}-${i}`}>
                            <TableCell className="font-medium whitespace-nowrap">
                              {new Date(h.timestamp).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, {new Date(h.timestamp).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                            </TableCell>
                            <TableCell>{isNoGPS ? "N/A" : `${Number(h.lat).toFixed(7)}, ${Number(h.lng).toFixed(7)}`}</TableCell>
                            <TableCell>{branchName}</TableCell>
                            <TableCell>{isNoGPS || distance === null ? "-" : `${Math.round(distance)} m`}</TableCell>
                            <TableCell>
                              {isNoGPS ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 dark:bg-slate-500/20 dark:text-slate-300 text-[10px] font-bold border border-slate-200 dark:border-slate-500/30 uppercase tracking-widest">
                                  <div className="w-1.5 h-1.5 rounded-full bg-slate-500" />No GPS
                                </span>
                              ) : isOffSite ? (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-orange-100 text-orange-700 dark:bg-orange-500/20 dark:text-orange-300 text-[10px] font-bold border border-orange-200 dark:border-orange-500/30 uppercase tracking-widest">
                                  <div className="w-1.5 h-1.5 rounded-full bg-orange-500" />Off-Site {h.is_update ? "- UPDATED" : ""}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 text-[10px] font-bold border border-emerald-200 dark:border-emerald-500/30 uppercase tracking-widest">
                                  <div className="w-1.5 h-1.5 rounded-full bg-emerald-500" />On-Site {h.is_update ? "- UPDATED" : ""}
                                </span>
                              )}
                            </TableCell>
                            <TableCell>
                              {h.attendance_status ? (() => {
                                const statusColors: Record<string, string> = {
                                  'Clock In': 'bg-blue-100 text-blue-700 dark:bg-blue-500/20 dark:text-blue-300 border-blue-200 dark:border-blue-500/30',
                                  'Clock Out': 'bg-indigo-100 text-indigo-700 dark:bg-indigo-500/20 dark:text-indigo-300 border-indigo-200 dark:border-indigo-500/30',
                                  'Replacement Leave': 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
                                  'Outstation': 'bg-purple-100 text-purple-700 dark:bg-purple-500/20 dark:text-purple-300 border-purple-200 dark:border-purple-500/30',
                                };
                                const dotColors: Record<string, string> = {
                                  'Clock In': 'bg-blue-500', 'Clock Out': 'bg-indigo-500',
                                  'Replacement Leave': 'bg-amber-500', 'Outstation': 'bg-purple-500',
                                };
                                const cls = statusColors[h.attendance_status] || 'bg-teal-100 text-teal-700 dark:bg-teal-500/20 dark:text-teal-300 border-teal-200 dark:border-teal-500/30';
                                const dot = dotColors[h.attendance_status] || 'bg-teal-500';
                                return (
                                  <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-black border uppercase tracking-widest ${cls}`}>
                                    <div className={`w-1.5 h-1.5 rounded-full ${dot}`} />
                                    {h.attendance_status}
                                  </span>
                                );
                              })() : (
                                <span className="text-muted-foreground">-</span>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
                              <button 
                  onClick={() => {
                    const el = document.getElementById('location-history-scroll');
                    if (el) el.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className="absolute bottom-16 right-6 z-50 p-3 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-full shadow-lg hover:bg-slate-50 dark:hover:bg-slate-700 hover:scale-105 transition-all text-slate-600 dark:text-slate-300"
                  title="Scroll to Top"
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M12 19V5M5 12l7-7 7 7"/>
                  </svg>
                </button>
{/* Footer: showing count + Load More */}
              {!historyLoading && history.length > 0 && (
                <div className="border-t border-border px-4 py-3 flex items-center justify-between bg-card/80">
                  <span className="text-xs text-muted-foreground">
                    Showing {history.length.toLocaleString()} of {historyTotal.toLocaleString()} records
                  </span>
                  {historyHasMore ? (
                    <Button
                      onClick={loadMoreHistory}
                      disabled={historyLoadingMore}
                      variant="outline"
                      size="sm"
                      className="text-xs font-bold uppercase tracking-widest"
                    >
                      {historyLoadingMore ? "Loading..." : "Load More"}
                    </Button>
                  ) : (
                    <span className="text-xs text-muted-foreground italic">All location history loaded</span>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
      </>
    );
}

