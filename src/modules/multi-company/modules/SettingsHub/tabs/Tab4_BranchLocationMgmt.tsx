import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Card, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Slider } from '@/components/ui/slider';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import {
  MapPin,
  Plus,
  Edit,
  Navigation,
  Sliders,
  Check,
  AlertCircle,
  Loader2,
  Moon,
  AlertTriangle,
  Search,
  Building2,
  Trash2,
  LayoutGrid,
  List,
  Users,
  TrendingUp,
  UserCheck,
  Leaf,
  Briefcase,
  UserX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { API_BASE_URL } from '@/config/api';
import { TablePagination } from '@/components/common/TablePagination';
import { BranchDetailView } from '@/components/branches/BranchDetailView';
import { useCompany } from '../../../contexts/CompanyContext';
import { multiCompanyApi } from '../../../services/multiCompanyApi';
import { CompanyBranch, WorkSchedule } from '../../../types/multiCompany.types';
import PageActions from '@/components/layout/PageActions';
import {
  toProperCase,
  formatBranchDisplayName,
  parseCoordinates,
  smartGeocode,
  fastReverseGeocode,
} from '@/utils/branchUtils';
import {
  normalizeZoneCode,
  formatZoneDisplayName,
  getOperatingZoneOptionsFromSchedules,
} from '@/utils/scheduleZoneUtils';
import { MapContainer, TileLayer, Marker as LeafletMarker, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

// Fix default Leaflet marker icons broken by bundlers
delete (L.Icon.Default.prototype as any)._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

const createTab4BranchPinIcon = () =>
  L.divIcon({
    className: 'branch-location-pin',
    html: `<div style="width: 28px; height: 40px; display: flex; align-items: flex-end; justify-content: center; filter: drop-shadow(0 3px 6px rgba(0,0,0,0.4)); cursor: grab;">
      <svg viewBox="0 0 24 36" width="28" height="40" fill="none" xmlns="http://www.w3.org/2000/svg">
        <path d="M12 0C5.373 0 0 5.373 0 12c0 9 12 24 12 24s12-15 12-24C24 5.373 18.627 0 12 0z" fill="#942392"/>
        <circle cx="12" cy="12" r="5" fill="white"/>
      </svg>
    </div>`,
    iconSize: [28, 40],
    iconAnchor: [14, 40],
  });

function Tab4LocationPickerMap({
  lat,
  lng,
  onPickLocation,
  flyToTrigger,
}: {
  lat: number;
  lng: number;
  onPickLocation: (lat: number, lng: number) => void;
  flyToTrigger?: number;
}) {
  const map = useMap();
  const markerRef = useRef<any>(null);

  useEffect(() => {
    map.invalidateSize();
    const t = setTimeout(() => {
      try {
        map.invalidateSize();
      } catch (e) {
        // ignore
      }
    }, 200);
    return () => clearTimeout(t);
  }, [map]);

  const prevTrigger = useRef(flyToTrigger);
  useEffect(() => {
    if (flyToTrigger !== undefined && flyToTrigger !== prevTrigger.current) {
      prevTrigger.current = flyToTrigger;
      if (!isNaN(lat) && !isNaN(lng)) {
        try {
          map.flyTo([lat, lng], map.getZoom() || 16, { duration: 0.6 });
        } catch (e) {
          // ignore
        }
      }
    }
  }, [flyToTrigger, lat, lng, map]);

  useMapEvents({
    click(e) {
      onPickLocation(e.latlng.lat, e.latlng.lng);
    },
  });

  const pinIcon = useMemo(() => createTab4BranchPinIcon(), []);

  return (
    <LeafletMarker
      ref={markerRef}
      position={[lat, lng]}
      icon={pinIcon}
      draggable={true}
      eventHandlers={{
        dragend: () => {
          const marker = markerRef.current;
          if (marker != null) {
            const pos = marker.getLatLng();
            onPickLocation(pos.lat, pos.lng);
          }
        },
      }}
    />
  );
}

const STATIC_BRANCH_LOCATIONS: Record<string, string> = {
  HQ: 'Kemaman,Terengganu',
  KMM: 'Kemaman,Terengganu',
  CNH: 'Kemaman,Terengganu',
  KBG: 'Hulu Terengganu,Terengganu',
  TGG: 'Kuala Terengganu,Terengganu',
  DGN: 'Dungun,Terengganu',
  JTH: 'Besut,Terengganu',
  KBR: 'Kota Bharu,Kelantan',
  RMP: 'Rompin,Pahang',
  MZM: 'Muadzam Shah,Pahang',
  SHA: 'Shah Alam,Selangor',
  BBB: 'Bandar Baru Bangi,Selangor',
  KUL: 'Kuala Lumpur,Wilayah Persekutuan',
  IPH: 'Ipoh,Perak',
  MJG: 'Manjung,Perak',
  KKS: 'Kuala Kangsar,Perak',
  MLK: 'Melaka,Melaka',
  AOR: 'Alor Setar,Kedah',
  BTM: 'Bertam,Pulau Pinang',
  SNS: 'Seremban,Negeri Sembilan',
  BTP: 'Batu Pahat,Johor',
  JB: 'Johor Bharu,Johor',
  TWU: 'Tawau,Sabah',
};

const getBranchLeaderInfo = (branch: CompanyBranch) => {
  const isHQ = (branch?.code || '').toUpperCase() === 'HQ';
  const roleLabel = isHQ ? 'MANAGING DIRECTOR:' : 'BRANCH LEADER:';
  const tableRoleLabel = isHQ ? 'Managing Director' : 'Branch Leader';
  const name = (branch?.leader_name || '').trim() || '-';
  return { isHQ, roleLabel, tableRoleLabel, name };
};

export const Tab4_BranchLocationMgmt: React.FC = () => {
  const { companies, activeCompany } = useCompany();
  const [searchParams, setSearchParams] = useSearchParams();
  const branchParam = searchParams.get('branch');

  const [selectedCompanyId, setSelectedCompanyId] = useState<number>(activeCompany?.id || 1);
  const [branches, setBranches] = useState<CompanyBranch[]>([]);
  const [branchStats, setBranchStats] = useState<any[]>([]);
  const [workSchedules, setWorkSchedules] = useState<WorkSchedule[]>([]);
  const [zoneFilter, setZoneFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(() => {
    const saved = localStorage.getItem('organizationBranchesViewMode');
    return saved === 'list' || saved === 'grid' ? saved : 'grid';
  });
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    localStorage.setItem('organizationBranchesViewMode', viewMode);
  }, [viewMode]);

  // Modal states
  const [modalOpen, setModalOpen] = useState(false);
  const [editingBranch, setEditingBranch] = useState<CompanyBranch | null>(null);
  const [branchCode, setBranchCode] = useState('');
  const [branchName, setBranchName] = useState('');
  const [locationDistrict, setLocationDistrict] = useState('');
  const [operatingZone, setOperatingZone] = useState<string>('ZONE_B');
  const [latitude, setLatitude] = useState('5.3297');
  const [longitude, setLongitude] = useState('103.1370');
  const [radius, setRadius] = useState<number>(50); // Default 50m
  const [saving, setSaving] = useState(false);
  const [modalCompanyId, setModalCompanyId] = useState<number>(selectedCompanyId);
  const [modalWorkSchedules, setModalWorkSchedules] = useState<WorkSchedule[]>([]);
  const [loadingModalSchedules, setLoadingModalSchedules] = useState<boolean>(false);

  // Delete modal states
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<CompanyBranch | null>(null);
  const [deletingBranch, setDeletingBranch] = useState(false);

  const handleOpenDeleteModal = (b: CompanyBranch) => {
    const isMainCompanyHQ = (Number(b?.company_id) || 1) === 1 && (b?.code || '').toUpperCase() === 'HQ';
    if (isMainCompanyHQ) {
      toast.error('Cannot delete default Rayhar HQ branch');
      return;
    }
    setBranchToDelete(b);
    setDeleteModalOpen(true);
  };

  const handleConfirmDeleteBranch = async () => {
    if (!branchToDelete) return;
    try {
      setDeletingBranch(true);
      const deletedCode = branchToDelete.code;
      await multiCompanyApi.deleteBranch(branchToDelete.id ?? deletedCode, branchToDelete.company_id);
      toast.success(`Branch ${deletedCode} deleted successfully`);
      setDeleteModalOpen(false);
      setBranchToDelete(null);
      if (branchParam && branchParam.toUpperCase() === deletedCode.toUpperCase()) {
        setSearchParams({});
      }
      await fetchBranches(selectedCompanyId);
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete branch');
    } finally {
      setDeletingBranch(false);
    }
  };

  const [schedulesCache, setSchedulesCache] = useState<Record<number, WorkSchedule[]>>({});

  const zoneOptions = useMemo(
    () => getOperatingZoneOptionsFromSchedules(workSchedules, selectedCompanyId),
    [workSchedules, selectedCompanyId]
  );

  const modalZoneOptions = useMemo(
    () =>
      getOperatingZoneOptionsFromSchedules(
        modalWorkSchedules.length > 0
          ? modalWorkSchedules
          : schedulesCache[modalCompanyId] || (modalCompanyId === selectedCompanyId ? workSchedules : []),
        modalCompanyId
      ),
    [modalWorkSchedules, schedulesCache, modalCompanyId, selectedCompanyId, workSchedules]
  );

  const handleModalCompanyChange = async (compId: number) => {
    setModalCompanyId(compId);
    if (schedulesCache[compId] && schedulesCache[compId].length > 0) {
      setModalWorkSchedules(schedulesCache[compId]);
      const cachedOptions = getOperatingZoneOptionsFromSchedules(schedulesCache[compId], compId);
      if (cachedOptions.length > 0) {
        setOperatingZone(cachedOptions[0].value);
      }
    }
    setLoadingModalSchedules(true);
    try {
      const scheds = await multiCompanyApi.getCompanyWorkSchedules(compId).catch(() => []);
      setSchedulesCache(prev => ({ ...prev, [compId]: scheds }));
      setModalWorkSchedules(scheds);
      const newZoneOptions = getOperatingZoneOptionsFromSchedules(scheds, compId);
      if (newZoneOptions.length > 0) {
        setOperatingZone((prev) => {
          const stillValid = newZoneOptions.some(
            (opt) => opt.value === prev || opt.value === normalizeZoneCode(prev)
          );
          return stillValid ? prev : newZoneOptions[0].value;
        });
      }
    } catch (e) {
      console.error("Failed to load work schedules for company:", e);
    } finally {
      setLoadingModalSchedules(false);
    }
  };

  const filteredBranches = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return branches.filter((b) => {
      const bZone = b.operating_zone || 'STANDARD';
      const matchesZone =
        zoneFilter === 'ALL' ||
        bZone === zoneFilter ||
        normalizeZoneCode(b.operating_zone) === normalizeZoneCode(zoneFilter) ||
        (!b.operating_zone && zoneFilter === 'STANDARD');

      if (!matchesZone) return false;
      if (!q) return true;

      return (
        (b.name || '').toLowerCase().includes(q) ||
        (b.branch || '').toLowerCase().includes(q) ||
        (b.code || '').toLowerCase().includes(q) ||
        (b.location || '').toLowerCase().includes(q)
      );
    });
  }, [branches, zoneFilter, searchQuery]);

  const gridBranches = useMemo(() => {
    return [...filteredBranches].sort((a, b) => {
      const aHQ = (a.code || '').toUpperCase() === 'HQ' ? 0 : 1;
      const bHQ = (b.code || '').toUpperCase() === 'HQ' ? 0 : 1;
      if (aHQ !== bHQ) return aHQ - bHQ;
      return (a.name || a.code || '').localeCompare(b.name || b.code || '');
    });
  }, [filteredBranches]);

  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(10);
  const tableRef = useRef<HTMLTableElement | null>(null);

  useEffect(() => {
    setCurrentPage(1);
  }, [zoneFilter, searchQuery, selectedCompanyId]);

  const totalPages = Math.max(1, Math.ceil(filteredBranches.length / pageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);

  const paginatedBranches = useMemo(() => {
    const start = (safeCurrentPage - 1) * pageSize;
    return filteredBranches.slice(start, start + pageSize);
  }, [filteredBranches, safeCurrentPage, pageSize]);

  const selectedBranch = useMemo(() => {
    if (!branchParam) return null;
    return (
      branches.find(
        (b) => (b.code || '').toUpperCase() === branchParam.toUpperCase()
      ) || null
    );
  }, [branches, branchParam]);

  // Map Picker Modal states
  const [isMapModalOpen, setIsMapModalOpen] = useState(false);
  const [mapFlyToTrigger, setMapFlyToTrigger] = useState(0);
  const [mapLat, setMapLat] = useState('5.3297');
  const [mapLng, setMapLng] = useState('103.1370');
  const [mapAddress, setMapAddress] = useState('');
  const [pasteCoordsInput, setPasteCoordsInput] = useState('');
  const [directMapBranch, setDirectMapBranch] = useState<CompanyBranch | null>(null);
  const [savingMapCoords, setSavingMapCoords] = useState(false);

  // Geofence modes modal
  const [geofenceModalOpen, setGeofenceModalOpen] = useState(false);
  const [selectedBranchForModes, setSelectedBranchForModes] = useState<CompanyBranch | null>(null);
  const [nightShiftRadius, setNightShiftRadius] = useState<number>(150);
  const [emergencyRadius, setEmergencyRadius] = useState<number>(500);

  useEffect(() => {
    if (activeCompany?.id) setSelectedCompanyId(activeCompany.id);
  }, [activeCompany?.id]);

  useEffect(() => {
    const handler = (e: any) => {
      if (e.detail?.company?.id) {
        setSelectedCompanyId(e.detail.company.id);
        void fetchBranches(e.detail.company.id);
      }
    };
    window.addEventListener('rayhar_company_switched', handler);
    return () => window.removeEventListener('rayhar_company_switched', handler);
  }, []);

  const fetchBranchStats = async (cId: number) => {
    try {
      const response = await fetch(`${API_BASE_URL}/api/branches-stats?company_id=${cId}`);
      const data = await response.json();
      if (data?.success && Array.isArray(data.stats)) {
        setBranchStats(data.stats);
      }
    } catch (err) {
      console.error('Error fetching branch stats:', err);
    }
  };

  const fetchBranches = async (cId: number) => {
    try {
      setLoading(true);
      const [res, scheds, branchesMetaRes, statsRes] = await Promise.all([
        multiCompanyApi.getCompanyBranches(cId),
        multiCompanyApi.getCompanyWorkSchedules(cId).catch(() => []),
        fetch(`${API_BASE_URL}/api/branches?company_id=${cId}`)
          .then((r) => r.json())
          .catch(() => ({})),
        fetch(`${API_BASE_URL}/api/branches-stats?company_id=${cId}`)
          .then((r) => r.json())
          .catch(() => ({})),
      ]);

      const leaderMap: Record<string, string> = {};
      if (branchesMetaRes?.success && Array.isArray(branchesMetaRes.branches)) {
        branchesMetaRes.branches.forEach((bm: any) => {
          if (bm?.code && bm?.leader_name) {
            leaderMap[String(bm.code).toUpperCase()] = bm.leader_name;
          }
        });
      }

      const mergedBranches = (res || []).map((b) => ({
        ...b,
        leader_name: b.leader_name || leaderMap[(b.code || '').toUpperCase()] || null,
      }));

      setBranches(mergedBranches);
      setWorkSchedules(scheds);
      setSchedulesCache((prev) => ({ ...prev, [cId]: scheds }));
      if (statsRes?.success && Array.isArray(statsRes.stats)) {
        setBranchStats(statsRes.stats);
      }
    } catch (err) {
      console.error('Failed to load branches:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void fetchBranches(selectedCompanyId);
    const interval = setInterval(() => {
      void fetchBranchStats(selectedCompanyId);
    }, 10000);
    return () => clearInterval(interval);
  }, [selectedCompanyId]);

  useEffect(() => {
    const handleAppRefresh = () => {
      void fetchBranches(selectedCompanyId);
    };
    window.addEventListener('app:refresh', handleAppRefresh);
    return () => window.removeEventListener('app:refresh', handleAppRefresh);
  }, [selectedCompanyId]);

  const handleOpenAddModal = () => {
    setEditingBranch(null);
    setBranchCode('');
    setBranchName('');
    setLocationDistrict('');
    const curCompId = selectedCompanyId || activeCompany?.id || 1;
    setModalCompanyId(curCompId);
    const initialScheds = schedulesCache[curCompId] || (curCompId === selectedCompanyId ? workSchedules : []);
    setModalWorkSchedules(initialScheds);
    const curOptions = getOperatingZoneOptionsFromSchedules(initialScheds, curCompId);
    setOperatingZone(curOptions[0]?.value || 'STANDARD');
    setLatitude('5.3297');
    setLongitude('103.1370');
    setRadius(50);
    setModalOpen(true);
    void handleModalCompanyChange(curCompId);
  };

  const handleOpenEditModal = (b: CompanyBranch) => {
    setEditingBranch(b);
    setBranchCode(b.code);
    setBranchName(b.name || b.branch || '');
    setLocationDistrict(b.location || '');
    const curCompId = b.company_id || selectedCompanyId || activeCompany?.id || 1;
    setModalCompanyId(curCompId);
    const initialScheds = schedulesCache[curCompId] || (curCompId === selectedCompanyId ? workSchedules : []);
    setModalWorkSchedules(initialScheds);
    const curOptions = getOperatingZoneOptionsFromSchedules(initialScheds, curCompId);
    const branchZone = b.operating_zone;
    const validZone = curOptions.some(opt => opt.value === branchZone || opt.value === normalizeZoneCode(branchZone))
      ? branchZone
      : curOptions[0]?.value || 'STANDARD';
    setOperatingZone(validZone);
    setLatitude(b.latitude ? b.latitude.toString() : '5.3297');
    setLongitude(b.longitude ? b.longitude.toString() : '103.1370');
    setRadius(b.radius || 50);
    setModalOpen(true);
    void handleModalCompanyChange(curCompId);
  };

  const handleSmartSearch = async () => {
    if (!locationDistrict.trim()) return;
    toast.loading("Searching coordinates...");
    try {
      const res = await smartGeocode(locationDistrict);
      toast.dismiss();
      if (res) {
        setLatitude(res.lat);
        setLongitude(res.lon);
        toast.success("Coordinates found & updated!");
      } else {
        toast.error("Could not find coordinates. Try entering town or city name.");
      }
    } catch {
      toast.dismiss();
      toast.error("Search failed");
    }
  };

  const handleOpenMapModal = () => {
    setMapFlyToTrigger(prev => prev + 1);
    setDirectMapBranch(null);
    const curLat = latitude && !isNaN(parseFloat(latitude)) ? latitude : '5.3297';
    const curLng = longitude && !isNaN(parseFloat(longitude)) ? longitude : '103.1370';
    setMapLat(curLat);
    setMapLng(curLng);
    setPasteCoordsInput(`${curLat}, ${curLng}`);
    setMapAddress(locationDistrict || '');
    setIsMapModalOpen(true);
  };

  const handleQuickMapOpen = (b: CompanyBranch) => {
    setMapFlyToTrigger(prev => prev + 1);
    setDirectMapBranch(b);
    const curLat = b.latitude ? String(b.latitude) : '5.3297';
    const curLng = b.longitude ? String(b.longitude) : '103.1370';
    setMapLat(curLat);
    setMapLng(curLng);
    setPasteCoordsInput(`${curLat}, ${curLng}`);
    setMapAddress(b.location || '');
    setIsMapModalOpen(true);
  };

  const handlePasteCoordsChange = (val: string) => {
    setPasteCoordsInput(val);
    const parsed = parseCoordinates(val);
    if (parsed) {
      setMapLat(parsed.lat);
      setMapLng(parsed.lon);
    }
  };

  const handleApplyMapLocation = () => {
    let lat = parseFloat(String(mapLat));
    let lng = parseFloat(String(mapLng));
    const parsed = parseCoordinates(pasteCoordsInput);
    if (parsed) {
      lat = parsed.numLat;
      lng = parsed.numLng;
      setMapLat(parsed.lat);
      setMapLng(parsed.lon);
    }
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      const latStr = lat.toFixed(6);
      const lngStr = lng.toFixed(6);
      setMapLat(latStr);
      setMapLng(lngStr);
      setPasteCoordsInput(`${latStr}, ${lngStr}`);
      setMapFlyToTrigger(prev => prev + 1);
      toast.success("Coordinates applied to map!");
      fastReverseGeocode(lat, lng).then((addr) => {
        if (addr) setMapAddress(addr);
      }).catch(console.error);
    } else {
      toast.error("Please enter valid latitude (-90 to 90) and longitude (-180 to 180)");
    }
  };

  const handleSaveMapCoordinates = async () => {
    const latNum = parseFloat(String(mapLat));
    const lngNum = parseFloat(String(mapLng));
    if (isNaN(latNum) || isNaN(lngNum)) {
      toast.error("Please enter valid coordinates");
      return;
    }
    const latStr = latNum.toFixed(6);
    const lngStr = lngNum.toFixed(6);

    if (directMapBranch) {
      try {
        setSavingMapCoords(true);
        await multiCompanyApi.updateBranch(directMapBranch.id ?? directMapBranch.code, {
          latitude: latNum,
          longitude: lngNum,
          location: mapAddress || directMapBranch.location,
          company_id: directMapBranch.company_id
        }, directMapBranch.company_id);
        toast.success(`Coordinates saved for ${directMapBranch.name || directMapBranch.code}!`);
        setIsMapModalOpen(false);
        setDirectMapBranch(null);
        await fetchBranches(selectedCompanyId);
      } catch (err: any) {
        toast.error(err.message || 'Failed to save branch coordinates');
      } finally {
        setSavingMapCoords(false);
      }
    } else {
      setLatitude(latStr);
      setLongitude(lngStr);
      if (mapAddress) {
        setLocationDistrict(mapAddress);
      }
      setIsMapModalOpen(false);
      toast.success("Coordinates applied to branch form!");
    }
  };

  const handleSaveBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchCode.trim() || !branchName.trim()) {
      toast.error('Branch code and branch name are required');
      return;
    }

    try {
      setSaving(true);
      const payload: Partial<CompanyBranch> = {
        code: branchCode.trim().toUpperCase(),
        name: toProperCase(branchName.trim()),
        location: locationDistrict.trim(),
        operating_zone: operatingZone,
        latitude: parseFloat(latitude),
        longitude: parseFloat(longitude),
        radius: Number(radius),
        company_id: modalCompanyId
      };

      const cleanNewCode = branchCode.trim().toUpperCase();
      if (editingBranch) {
        await multiCompanyApi.updateBranch(editingBranch.id ?? editingBranch.code, payload, editingBranch.company_id);
        toast.success(`Updated branch ${branchName} successfully!`);
        if (
          branchParam &&
          branchParam.toUpperCase() === editingBranch.code.toUpperCase() &&
          cleanNewCode !== editingBranch.code.toUpperCase()
        ) {
          setSearchParams({ branch: cleanNewCode });
        }
      } else {
        await multiCompanyApi.createCompanyBranch(modalCompanyId, payload);
        const compName = companies.find(c => c.id === modalCompanyId)?.company_name || 'company';
        toast.success(`Registered branch ${branchName} for ${compName}!`);
      }

      if (modalCompanyId !== selectedCompanyId) {
        setSelectedCompanyId(modalCompanyId);
        await fetchBranches(modalCompanyId);
      } else {
        await fetchBranches(selectedCompanyId);
      }
      setModalOpen(false);
      window.dispatchEvent(new CustomEvent('app:refresh'));
      window.dispatchEvent(new CustomEvent('rayhar_branches_updated', { detail: { oldCode: editingBranch?.code, newCode: cleanNewCode, name: payload.name } }));
    } catch (err: any) {
      toast.error(err.message || 'Error saving branch');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenGeofenceModes = (b: CompanyBranch) => {
    setSelectedBranchForModes(b);
    const night = b.geofence_settings?.find(g => g.mode === 'night_shift');
    const emerg = b.geofence_settings?.find(g => g.mode === 'emergency');
    setNightShiftRadius(night ? night.radius_meter : 150);
    setEmergencyRadius(emerg ? emerg.radius_meter : 500);
    setGeofenceModalOpen(true);
  };

  const handleSaveGeofenceModes = async () => {
    if (!selectedBranchForModes) return;
    try {
      setSaving(true);
      await Promise.all([
        multiCompanyApi.setBranchGeofenceMode(selectedBranchForModes.id ?? selectedBranchForModes.code, {
          mode: 'night_shift',
          radius_meter: nightShiftRadius,
          active_from: '20:00:00',
          active_until: '06:00:00',
          company_id: selectedBranchForModes.company_id
        }),
        multiCompanyApi.setBranchGeofenceMode(selectedBranchForModes.id ?? selectedBranchForModes.code, {
          mode: 'emergency',
          radius_meter: emergencyRadius,
          company_id: selectedBranchForModes.company_id
        })
      ]);

      toast.success(`Geofence modes updated for ${selectedBranchForModes.name}`);
      await fetchBranches(selectedCompanyId);
      setGeofenceModalOpen(false);
    } catch (err: any) {
      toast.error(err.message || 'Failed to save modes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {selectedBranch ? (
        <BranchDetailView
          branch={selectedBranch}
          workSchedules={workSchedules}
          onBack={() => setSearchParams({})}
          onEdit={handleOpenEditModal}
          onDelete={handleOpenDeleteModal}
          onOpenMap={handleQuickMapOpen}
          onOpenModes={handleOpenGeofenceModes}
        />
      ) : (
        <>
          <PageActions>
            <div className="flex flex-wrap items-center gap-2.5">
              <Select value={zoneFilter} onValueChange={setZoneFilter}>
                <SelectTrigger className="w-52 h-9 px-3 rounded-xl border-border dark:border-neutral-800 bg-background dark:bg-neutral-900 text-xs font-bold shrink-0 shadow-xs">
                  <SelectValue placeholder="All Operating Zones" />
                </SelectTrigger>
                <SelectContent className="rounded-xl">
                  <SelectItem value="ALL" className="text-xs font-bold">All Operating Zones</SelectItem>
                  {zoneOptions.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value} className="text-xs font-bold">
                      {opt.shortLabel} — {opt.scheduleName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              {/* Grid | List View Toggle (matching Branch Overview) */}
              <div className="flex items-center h-9 gap-1 bg-muted/40 dark:bg-neutral-900/70 p-1 rounded-xl border border-border dark:border-neutral-800 shrink-0">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewMode('grid')}
                  className={`rounded-lg px-2.5 h-full gap-1.5 text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-[#942392] text-white hover:bg-[#942392]/90 hover:text-white shadow-md'
                      : 'text-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Grid</span>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setViewMode('list')}
                  className={`rounded-lg px-2.5 h-full gap-1.5 text-xs font-black uppercase tracking-wider transition-all duration-200 cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-[#942392] text-white hover:bg-[#942392]/90 hover:text-white shadow-md'
                      : 'text-foreground hover:bg-muted/50 hover:text-foreground'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                  <span>List</span>
                </Button>
              </div>

              <Button
                onClick={handleOpenAddModal}
                className="bg-[#942392] hover:bg-[#800A7A] text-white font-black text-xs uppercase tracking-wider shadow-sm h-9 px-4 rounded-xl cursor-pointer"
              >
                Register Branch
              </Button>
            </div>
          </PageActions>

          {/* Active Company Context Badge + Total Count + Search */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-[#942392]/10 dark:bg-purple-950/40 border border-[#942392]/20 text-xs font-bold text-foreground">
                <Building2 className="w-3.5 h-3.5 text-[#942392] dark:text-purple-300 shrink-0" />
                <span className="text-[10px] font-black uppercase tracking-wider text-muted-foreground">Active Company:</span>
                <span className="font-black text-[#942392] dark:text-purple-200 uppercase tracking-wide">
                  {companies.find(c => c.id === selectedCompanyId)?.company_name || activeCompany?.company_name || 'Rayhar Travels'}
                </span>
              </div>

              <Badge
                variant="outline"
                className="px-2.5 py-1.5 text-xs font-bold bg-muted/30 border-border/60 flex items-center justify-center rounded-xl h-8 shrink-0"
              >
                Total{' '}
                <span className="ml-1.5 flex items-center justify-center bg-[#942392] text-white rounded-md h-5 min-w-[20px] px-1.5 text-[9px] font-black leading-none shrink-0">
                  {filteredBranches.length}
                </span>
              </Badge>
            </div>

            <div className="relative w-full sm:w-60">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
              <Input
                placeholder="Search branches..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8 pr-8 h-9 rounded-xl border-border dark:border-neutral-800 bg-background dark:bg-neutral-900 focus-visible:ring-[#942392]/30 text-xs font-medium"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Grid View vs List View */}
          {loading ? (
            viewMode === 'grid' ? (
              <div className="pt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="bg-card/60 backdrop-blur-md rounded-[28px] border border-border/50 p-6 space-y-5"
                  >
                    <div className="flex items-start justify-between">
                      <div className="space-y-2">
                        <Skeleton className={`h-5 ${idx % 2 === 0 ? 'w-40' : 'w-32'} rounded-lg`} />
                        <Skeleton className="h-3 w-24 rounded" />
                      </div>
                      <Skeleton className="w-10 h-10 rounded-xl shrink-0" />
                    </div>
                    <div className="grid grid-cols-4 gap-2 pt-2">
                      <Skeleton className="h-14 rounded-xl" />
                      <Skeleton className="h-14 rounded-xl" />
                      <Skeleton className="h-14 rounded-xl" />
                      <Skeleton className="h-14 rounded-xl" />
                    </div>
                    <div className="flex justify-between pt-2">
                      <Skeleton className="h-3 w-24 rounded" />
                      <Skeleton className="h-3 w-20 rounded" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden">
                <div className="p-6 space-y-3">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="flex items-center justify-between gap-4 py-3 border-b border-border/40 last:border-0">
                      <Skeleton className="h-4 w-16 rounded" />
                      <Skeleton className={`h-4 ${i % 2 === 0 ? 'w-40' : 'w-32'} rounded`} />
                      <Skeleton className="h-4 w-28 rounded hidden sm:block" />
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </div>
                  ))}
                </div>
              </Card>
            )
          ) : filteredBranches.length === 0 ? (
            <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden">
              <div className="p-10 text-center space-y-2">
                <MapPin className="w-8 h-8 mx-auto text-muted-foreground/30" />
                <p className="text-xs text-muted-foreground font-medium">
                  {branches.length === 0
                    ? `No branches registered yet for ${companies.find(c => c.id === selectedCompanyId)?.company_name || 'this company'}.`
                    : 'No branches match your current filter or search.'}
                </p>
              </div>
            </Card>
          ) : viewMode === 'grid' ? (
            <div className="pt-10 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6 sm:gap-8 gap-y-12 sm:gap-y-14">
              {gridBranches.map((b) => {
                const stat = branchStats.find(
                  (s) => (s.branch || '').toUpperCase() === (b.code || '').toUpperCase()
                );
                const totalEmployees = stat ? stat.total_employees : 0;
                const presentToday = stat ? stat.present_today : 0;
                const onLeave = stat ? stat.on_leave : 0;
                const outstation = stat ? stat.outstation || 0 : 0;
                const absent = Math.max(
                  0,
                  totalEmployees - presentToday - onLeave - outstation
                );
                const attendanceRate =
                  totalEmployees > 0
                    ? Math.round((presentToday / totalEmployees) * 100)
                    : 0;
                const location =
                  b.location &&
                  b.location !== 'Rayhar Branch' &&
                  b.location !== 'RAYHAR BRANCH' &&
                  b.location !== ''
                    ? b.location
                    : STATIC_BRANCH_LOCATIONS[(b.code || '').toUpperCase()] || 'Rayhar Branch';
                const leaderInfo = getBranchLeaderInfo(b);
                const leader = leaderInfo.name;

                return (
                  <Card
                    key={b.code}
                    className="isolate cursor-pointer hover:shadow-[0_25px_60px_-15px_rgba(0,0,0,0.18)] hover:-translate-y-1.5 transition-all duration-300 border border-slate-100 dark:border-slate-800/80 shadow-[0_16px_40px_rgba(0,0,0,0.07),0_4px_12px_rgba(0,0,0,0.03)] dark:shadow-[0_20px_45px_rgba(0,0,0,0.45)] bg-card overflow-visible group rounded-[32px] relative flex flex-col justify-between h-full"
                    onClick={() => setSearchParams({ branch: b.code })}
                  >
                    {/* Floating Icon Circle */}
                    <div className="absolute -top-10 left-1/2 -translate-x-1/2 w-[80px] h-[80px] rounded-full bg-card p-1 shadow-[0_8px_25px_rgba(0,0,0,0.12)] border-[3px] border-white dark:border-slate-800 flex items-center justify-center z-10 group-hover:scale-105 transition-transform duration-300">
                      <div className="w-full h-full rounded-full bg-[#EDE4F0] dark:bg-purple-950/60 flex items-center justify-center">
                        <Building2 className="w-8 h-8 text-[#942392]" strokeWidth={2.2} />
                      </div>
                    </div>

                    {/* Top Left Zone Badge */}
                    <div className="absolute top-4 left-4 flex items-center gap-1.5 z-10">
                      <div
                        className={`font-extrabold text-[9px] print:text-[13px] h-7 px-2.5 shadow-sm rounded-xl flex items-center justify-center border ${
                          normalizeZoneCode(b.operating_zone) === 'ZONE_A'
                            ? 'bg-amber-50/95 dark:bg-amber-950/60 border-amber-200/80 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                            : 'bg-purple-50/95 dark:bg-purple-950/60 border-purple-200/80 dark:border-purple-800 text-[#942392] dark:text-purple-300'
                        }`}
                      >
                        {formatZoneDisplayName(b.operating_zone || 'ZONE_B')}
                      </div>
                    </div>

                    {/* Top Right Badges */}
                    <div className="absolute top-4 right-4 flex items-center gap-1.5 z-10">
                      <div className="font-extrabold text-[9px] print:text-[13px] h-7 px-2.5 bg-white/95 dark:bg-slate-800/95 border border-slate-200/80 dark:border-slate-700 text-slate-800 dark:text-slate-200 shadow-sm rounded-xl flex items-center justify-center">
                        {b.code}
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="w-7 h-7 bg-white/95 dark:bg-slate-800/95 text-slate-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-xl shadow-sm border border-slate-200/80 dark:border-slate-700 flex items-center justify-center cursor-pointer"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenDeleteModal(b);
                        }}
                        title={`Delete branch ${b.code}`}
                        aria-label={`Delete branch ${b.code}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>

                    <CardContent className="p-0 pt-12 sm:pt-14 relative flex-1 flex flex-col justify-between">
                      {/* Branch Info */}
                      <div className="flex flex-col items-center px-4 pt-1 pb-4">
                        <h3 className="font-semibold text-slate-800 dark:text-slate-100 text-lg leading-tight text-center">
                          {formatBranchDisplayName(b) || toProperCase(b.name || b.branch)}
                        </h3>
                        <div className="flex items-center justify-center gap-1.5 mt-2 px-2 max-w-full">
                          <MapPin className="w-3.5 h-3.5 text-[#942392] shrink-0" />
                          <span className="text-[8px] print:text-[13px] font-extrabold text-slate-400 dark:text-slate-500 uppercase tracking-widest leading-tight text-center line-clamp-1">
                            {location}
                          </span>
                        </div>
                      </div>

                      {/* 4 Stats */}
                      <div className="flex items-center justify-between border-t border-b border-slate-100 dark:border-slate-800/80 py-4 mx-4">
                        {/* Present */}
                        <div className="flex-1 flex flex-col items-center border-r border-slate-100 dark:border-slate-800 last:border-0">
                          <UserCheck className="w-5 h-5 text-[#942392] mb-1.5" strokeWidth={2.2} />
                          <p className="text-xl font-black text-[#942392] leading-none">{presentToday}</p>
                          <p className="text-[9px] print:text-[13px] font-black text-[#942392] uppercase mt-1 tracking-widest">
                            Present
                          </p>
                        </div>
                        {/* Leave */}
                        <div className="flex-1 flex flex-col items-center border-r border-slate-100 dark:border-slate-800 last:border-0">
                          <Leaf className="w-5 h-5 text-amber-500 mb-1.5" strokeWidth={2.2} />
                          <p className="text-xl font-black text-amber-500 leading-none">{onLeave}</p>
                          <p className="text-[9px] print:text-[13px] font-black text-amber-500 uppercase mt-1 tracking-widest">
                            Leave
                          </p>
                        </div>
                        {/* Outstation */}
                        <div className="flex-1 flex flex-col items-center border-r border-slate-100 dark:border-slate-800 last:border-0">
                          <Briefcase className="w-5 h-5 text-[#942392] mb-1.5" strokeWidth={2.2} />
                          <p className="text-xl font-black text-[#942392] leading-none">{outstation}</p>
                          <p className="text-[9px] print:text-[13px] font-black text-[#942392] uppercase mt-1 tracking-widest">
                            Outstation
                          </p>
                        </div>
                        {/* Absent */}
                        <div className="flex-1 flex flex-col items-center">
                          <UserX className="w-5 h-5 text-amber-500 mb-1.5" strokeWidth={2.2} />
                          <p className="text-xl font-black text-amber-500 leading-none">{absent}</p>
                          <p className="text-[9px] print:text-[13px] font-black text-amber-500 uppercase mt-1 tracking-widest">
                            Absent
                          </p>
                        </div>
                      </div>

                      {/* Bottom Footer */}
                      <div className="px-6 py-4 flex items-center justify-between gap-2 min-h-[58px]">
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex items-center gap-1.5">
                            <Users className="w-4 h-4 text-[#942392]" strokeWidth={2.2} />
                            <span className="text-sm font-black text-slate-800 dark:text-slate-200">
                              {totalEmployees}
                            </span>
                          </div>
                          <div className="h-4 w-px bg-slate-200 dark:bg-slate-700" />
                          <div className="flex items-center gap-1.5">
                            <TrendingUp className="w-4 h-4 text-amber-500" strokeWidth={2.2} />
                            <span className="text-sm font-black text-slate-800 dark:text-slate-200">
                              {attendanceRate}%
                            </span>
                          </div>
                        </div>
                        <div className="h-4 w-px bg-slate-200 dark:bg-slate-700 mx-1 shrink-0" />
                        <div className="text-right min-w-0 flex-1 max-w-[185px]">
                          <p className="text-[9px] print:text-[13px] font-black text-black dark:text-white uppercase tracking-widest leading-none">
                            {leaderInfo.roleLabel}
                          </p>
                          <p
                            className="text-[10px] print:text-[13px] font-black text-black dark:text-white mt-0.5 uppercase line-clamp-2 leading-tight break-words"
                            title={leader}
                          >
                            {leader}
                          </p>
                        </div>
                      </div>
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          ) : (
            <Card className="border border-border dark:border-neutral-800 shadow-xs bg-white/70 dark:bg-card/70 backdrop-blur-md rounded-2xl overflow-hidden">
              <div className="overflow-x-auto max-h-[420px] overflow-y-auto custom-scrollbar">
                <table ref={tableRef} className="w-full text-left text-xs">
                  <thead className="bg-slate-100 dark:bg-neutral-800 border-b border-border dark:border-neutral-800 text-[11px] font-black uppercase tracking-wider text-black dark:text-white sticky top-0 z-10">
                    <tr>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Code</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Branch Name</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">District / City</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Zone</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">GPS Coordinates</th>
                      <th className="px-4 py-3.5 text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Normal Radius</th>
                      <th className="px-4 py-3.5 text-right text-[11px] font-black uppercase tracking-wider text-black dark:text-white">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/40 dark:divide-neutral-800/40">
                    {paginatedBranches.map((b) => (
                      <tr
                        key={b.code}
                        onClick={() => setSearchParams({ branch: b.code })}
                        className="cursor-pointer hover:bg-muted/40 dark:hover:bg-neutral-800/40 transition-colors"
                      >
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                            {b.code}
                          </span>
                        </td>
                        <td className="px-4 py-3.5 text-sm font-bold text-black dark:text-white hover:text-[#942392] dark:hover:text-purple-300 transition-colors">
                          {formatBranchDisplayName(b) || toProperCase(b.name || b.branch)}
                        </td>
                        <td className="px-4 py-3.5 text-xs text-muted-foreground">
                          {b.location || '—'}
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400">
                            {formatZoneDisplayName(b.operating_zone || 'ZONE_B')}
                          </span>
                        </td>
                        <td
                          className="px-4 py-3.5 font-mono text-xs"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => handleQuickMapOpen(b)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#942392]/10 text-[#942392] hover:bg-[#942392]/20 font-bold font-mono transition-all border border-[#942392]/25 cursor-pointer shadow-2xs hover:scale-[1.02]"
                            title="Click to view or edit location coordinates on map"
                          >
                            <MapPin className="w-3.5 h-3.5 text-[#942392] shrink-0" />
                            <span>{Number(b.latitude || 5.3297).toFixed(4)}°, {Number(b.longitude || 103.1370).toFixed(4)}°</span>
                          </button>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center justify-center px-3 py-1 text-[10px] tracking-wider font-extrabold uppercase rounded-full border-[1.5px] border-[#942392]/30 bg-[#942392]/10 text-[#942392] dark:text-[#f885d5]">
                            {b.radius || 50} meters
                          </span>
                        </td>
                        <td
                          className="px-4 py-3.5 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <div className="flex items-center justify-end gap-1.5">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleQuickMapOpen(b)}
                              className="h-8 px-2.5 rounded-full text-xs font-bold text-slate-700 dark:text-slate-300 hover:bg-[#942392]/10 hover:text-[#942392] cursor-pointer"
                              title="Open map & edit coordinates"
                            >
                              <MapPin className="w-3.5 h-3.5 mr-1 text-[#942392]" />
                              Map
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenGeofenceModes(b)}
                              className="h-8 px-2.5 rounded-full text-xs font-bold text-[#942392] hover:bg-[#942392]/10 cursor-pointer"
                              title="Multi-mode radius (Night shift, Emergency)"
                            >
                              Modes
                            </Button>

                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleOpenEditModal(b)}
                              className="h-8 px-3 rounded-full text-xs font-bold border-border/80 hover:bg-muted cursor-pointer"
                            >
                              Edit
                            </Button>

                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleOpenDeleteModal(b)}
                              className="h-8 w-8 p-0 rounded-full text-red-500 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 border border-red-200 dark:border-red-900/40 flex items-center justify-center shrink-0 cursor-pointer"
                              title={`Delete branch ${b.code}`}
                              aria-label={`Delete branch ${b.code}`}
                            >
                              <Trash2 className="w-4 h-4 text-red-500" />
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <TablePagination
                currentPage={safeCurrentPage}
                totalItems={filteredBranches.length}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                onPageSizeChange={setPageSize}
                tableRef={tableRef}
              />
            </Card>
          )}
        </>
      )}

      {/* Add / Edit Branch Dialog (Matching Screenshot 3 / Branches.tsx) */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-xl md:max-w-2xl max-h-[90vh] flex flex-col overflow-hidden [&>button]:text-white [&>button]:hover:text-white/80 border-none shadow-2xl rounded-3xl p-0 gap-0 bg-card my-auto">
          <DialogHeader className="bg-[#942392] p-5 sm:p-6 m-0 text-left border-b border-white/20 shrink-0">
            <DialogTitle className="text-white font-black uppercase tracking-tight m-0 text-lg">
              {editingBranch ? 'Edit Branch' : 'Add New Branch'}
            </DialogTitle>
            <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
              {editingBranch ? 'Update branch office configuration and geofence radius' : 'Insert a new regional branch office into the database'}
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveBranch} className="flex flex-col flex-1 min-h-0 overflow-hidden bg-card">
            {/* Scrollable Form Body */}
            <div className="px-5 sm:px-6 pt-4 pb-6 space-y-4 overflow-y-auto flex-1 min-h-0 overscroll-contain">
              {/* Locked Target Company Badge */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[9px] font-black text-foreground uppercase tracking-widest flex items-center gap-1.5">
                    <Building2 className="w-3.5 h-3.5 text-[#942392]" />
                    Target Company
                  </label>
                  <span className="text-[9px] font-bold text-[#942392]">
                    {loadingModalSchedules ? "Loading Schedules..." : "Work Schedule Scope"}
                  </span>
                </div>
                <div className="w-full h-11 px-4 rounded-xl border border-[#942392]/25 bg-[#942392]/[0.06] dark:bg-purple-950/30 flex items-center justify-between gap-2 text-xs font-black text-foreground select-none">
                  <span className="truncate uppercase text-[#942392] dark:text-purple-200">
                    {companies.find(c => c.id === modalCompanyId)?.company_name || activeCompany?.company_name || 'Rayhar Travels'}
                  </span>
                  <span className="text-[9px] font-black uppercase tracking-wider px-2 py-0.5 rounded-md border border-[#942392]/30 text-[#942392] dark:text-purple-300 bg-background/80 shrink-0">
                    {(companies.find(c => c.id === modalCompanyId)?.company_type || activeCompany?.company_type) === 'subsidiary' ? 'Subsidiary' : 'Main Company'}
                  </span>
                </div>
              </div>

              <div className="border-b border-border/60 my-2" />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="space-y-1.5 col-span-1">
                  <label className="text-[9px] font-black text-foreground uppercase tracking-widest">Branch Code</label>
                  <Input
                    placeholder="e.g. AOR"
                    value={branchCode}
                    onChange={(e) => setBranchCode(e.target.value.toUpperCase())}
                    className="w-full h-11 px-4 bg-background/30 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-black uppercase placeholder:normal-case outline-none"
                    required
                  />
                </div>
                <div className="space-y-1.5 col-span-1 md:col-span-2">
                  <label className="text-[9px] font-black text-foreground uppercase tracking-widest">Branch Name</label>
                  <Input
                    placeholder="e.g. ALOR SETAR"
                    value={branchName}
                    onChange={(e) => setBranchName(e.target.value)}
                    className="w-full h-11 px-4 bg-background/30 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold placeholder:normal-case uppercase outline-none"
                    required
                  />
                </div>
              </div>

              <div className="border-b border-border/60 my-2" />

              <div className="space-y-1.5 relative">
                <div className="flex items-center justify-between">
                  <label className="text-[9px] font-black text-foreground uppercase tracking-widest">Branch Location / District</label>
                  <button
                    type="button"
                    onClick={handleOpenMapModal}
                    className="text-[9px] font-bold text-[#942392] hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <MapPin className="w-3 h-3" /> Pick on Map
                  </button>
                </div>
                <div className="flex gap-2">
                  <Input
                    placeholder="Type address or paste coordinates & press Enter"
                    value={locationDistrict}
                    onChange={(e) => setLocationDistrict(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        void handleSmartSearch();
                      }
                    }}
                    className="w-full h-11 px-4 bg-background/30 border border-border/80 focus:border-[#942392] focus:ring-2 focus:ring-[#942392]/10 rounded-xl text-xs font-bold"
                  />
                  <button
                    type="button"
                    className="h-11 px-3.5 shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-[#942392]/10 text-[#942392] hover:bg-[#942392]/20 transition-colors border border-[#942392]/20 font-bold text-xs cursor-pointer"
                    onClick={() => void handleSmartSearch()}
                    title="Search coordinates from address"
                  >
                    <Search className="w-4 h-4" />
                    <span>Search</span>
                  </button>
                </div>
              </div>

              <div className="border-b border-border/60 my-2" />

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-[9px] font-black text-foreground uppercase tracking-widest">Operating Zone (From Work Schedule)</label>
                  <span className="text-[9px] font-bold text-[#942392]">Auto-Assigns to Target Scope</span>
                </div>
                {(() => {
                  const currentModalZone = modalZoneOptions.find((o) => o.value === operatingZone || o.value === normalizeZoneCode(operatingZone))?.value || modalZoneOptions[0]?.value || 'STANDARD';
                  const selectedOpt = modalZoneOptions.find((o) => o.value === currentModalZone) || modalZoneOptions[0];
                  const cleanCode = branchCode.trim().toUpperCase();
                  const origCode = (editingBranch?.code || '').trim().toUpperCase();
                  const baseCodes = selectedOpt
                    ? (origCode ? selectedOpt.branchCodes.filter((c) => c !== origCode) : selectedOpt.branchCodes)
                    : [];
                  const previewCodes = selectedOpt ? Array.from(
                    new Set([...baseCodes, ...(cleanCode ? [cleanCode] : [])])
                  ).sort() : [];

                  return (
                    <>
                      <Select value={currentModalZone} onValueChange={(val: any) => setOperatingZone(val)}>
                        <SelectTrigger className="w-full h-11 px-4 rounded-xl border border-input bg-transparent text-xs font-bold shadow-sm">
                          <SelectValue placeholder="Select Zone" />
                        </SelectTrigger>
                        <SelectContent className="rounded-xl">
                          {modalZoneOptions.map((opt) => (
                            <SelectItem key={opt.value} value={opt.value} className="text-xs font-bold">
                              {opt.fullLabel}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {selectedOpt && (
                        <div className="p-2.5 rounded-xl bg-muted/40 dark:bg-neutral-800/50 border border-border/60 space-y-1.5 text-[10px]">
                          <div className="flex flex-wrap items-center justify-between gap-1">
                            <span className="font-black text-foreground uppercase tracking-wider">
                              Schedule: {selectedOpt.scheduleName}
                            </span>
                            <span className="font-mono font-bold text-[#942392]">
                              {selectedOpt.hoursSummary}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-bold text-muted-foreground mr-1">Target Scope:</span>
                            {previewCodes.map((c) => (
                              <span
                                key={c}
                                className={`px-1.5 py-0.5 rounded font-mono font-bold ${
                                  c === cleanCode
                                    ? 'bg-[#942392] text-white'
                                    : 'bg-background dark:bg-neutral-900 text-foreground border border-border/60'
                                }`}
                              >
                                {c}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              <div className="border-b border-border/60 my-2" />

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label className="text-[9px] font-black text-foreground uppercase tracking-widest flex items-center gap-1">
                      <MapPin className="w-3.5 h-3.5 text-[#942392]" />
                      GPS Coordinates
                    </label>
                    <span className="text-[9px] font-bold text-[#942392]">Lat, Lng</span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      placeholder="e.g. 5.3297, 103.1370"
                      value={latitude && longitude ? `${latitude}, ${longitude}` : ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        const parsed = parseCoordinates(val);
                        if (parsed) {
                          setLatitude(parsed.lat);
                          setLongitude(parsed.lon);
                        } else if (val.includes(',')) {
                          const [lat, lng] = val.split(',').map(s => s.trim());
                          if (lat) setLatitude(lat);
                          if (lng) setLongitude(lng);
                        }
                      }}
                      className="w-full h-11 px-3 bg-muted/40 border border-border/80 focus:border-[#942392] rounded-xl text-xs font-mono font-bold"
                    />
                    <Button
                      type="button"
                      onClick={handleOpenMapModal}
                      className="h-11 px-3.5 shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-[#942392] hover:bg-[#800A7A] text-white font-black uppercase text-[10px] tracking-wider shadow-sm transition-all cursor-pointer"
                      title="Select GPS coordinates on Map"
                    >
                      <MapPin className="w-3.5 h-3.5" /> Select on Map
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <div className="flex justify-between items-center">
                    <label className="text-[9px] font-black text-foreground uppercase tracking-widest">Normal Geofence Radius</label>
                    <span className="text-[9px] font-black text-[#942392]">{radius}m</span>
                  </div>
                  <div className="flex items-center gap-4 h-11 px-3 bg-muted/20 border border-border/50 rounded-xl">
                    <input
                      type="range"
                      min="0"
                      max="500"
                      step="5"
                      value={radius || 50}
                      onChange={(e) => setRadius(Number(e.target.value))}
                      className="flex-1 h-2 rounded-full appearance-none cursor-pointer"
                      style={{
                        background: `linear-gradient(to right, #942392 0%, #942392 ${(((Number(radius || 50) - 0) / 500) * 100)}%, #e5e7eb ${(((Number(radius || 50) - 0) / 500) * 100)}%, #e5e7eb 100%)`
                      }}
                    />
                    <div className="text-[10px] font-black w-12 text-right bg-[#942392]/10 text-[#942392] py-1 px-1.5 rounded-md font-mono">
                      {radius}m
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* Pinned Action Footer */}
            <div className="border-t border-border/60 p-4 bg-card/95 backdrop-blur-xs flex justify-end gap-3 shrink-0">
              <Button type="button" variant="ghost" onClick={() => setModalOpen(false)} className="rounded-xl text-xs font-black uppercase cursor-pointer">
                Cancel
              </Button>
              <Button type="submit" disabled={saving} className="rounded-xl px-6 bg-[#942392] hover:bg-[#800A7A] text-white shadow-md text-xs font-black uppercase flex items-center gap-2 cursor-pointer">
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                {saving ? "Saving..." : (editingBranch ? "Save Branch" : "+ Add Branch")}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Map Picker Modal - Fast, with Paste Coordinates and Apply Location */}
      <Dialog open={isMapModalOpen} onOpenChange={setIsMapModalOpen}>
        <DialogContent className="w-[calc(100vw-2.5rem)] max-w-4xl max-h-[90vh] p-0 gap-0 border-none shadow-2xl overflow-hidden rounded-[24px] flex flex-col [&>button]:text-white [&>button]:hover:text-white/80 z-[70] my-auto">
          <div className="p-5 sm:p-6 bg-gradient-to-r from-[#942392] to-purple-600 text-white flex justify-between items-start shrink-0">
            <div>
              <DialogTitle className="text-lg font-black uppercase tracking-tight m-0 text-white flex items-center gap-2">
                <MapPin className="w-5 h-5 text-white" />
                {directMapBranch ? `Update Location: ${directMapBranch.name || directMapBranch.code}` : 'UPDATE BRANCH LOCATION & COORDINATES'}
              </DialogTitle>
              <DialogDescription className="text-xs print:text-[11px] font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
                Paste Google Maps coordinates, click on the map, or enter lat/long and apply
              </DialogDescription>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 h-[520px]">
            {/* Map Area */}
            <div className="md:col-span-7 relative h-full">
              {(() => {
                const curLat = parseFloat(String(mapLat)) || 5.3297;
                const curLng = parseFloat(String(mapLng)) || 103.1370;
                return (
                  <MapContainer
                    center={[curLat, curLng]}
                    zoom={16}
                    style={{ height: "100%", width: "100%", zIndex: 0 }}
                    scrollWheelZoom={true}
                  >
                    <TileLayer
                      url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                      attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                      subdomains={['a', 'b', 'c']}
                      maxZoom={19}
                    />
                    <Tab4LocationPickerMap
                      lat={curLat}
                      lng={curLng}
                      flyToTrigger={mapFlyToTrigger}
                      onPickLocation={(lat, lng) => {
                        const latStr = lat.toFixed(6);
                        const lngStr = lng.toFixed(6);
                        setMapLat(latStr);
                        setMapLng(lngStr);
                        setPasteCoordsInput(`${latStr}, ${lngStr}`);
                        fastReverseGeocode(lat, lng).then((addr) => {
                          if (addr) setMapAddress(addr);
                        }).catch(console.error);
                      }}
                    />
                  </MapContainer>
                );
              })()}
            </div>

            {/* Sidebar Controls */}
            <div className="md:col-span-5 p-4 sm:p-5 bg-slate-50 dark:bg-slate-900 flex flex-col h-full overflow-y-auto border-l border-border/50 min-w-0">
              <div className="space-y-4">
                {/* 1. Paste Coordinate Box */}
                <div className="space-y-1.5 p-3 rounded-xl bg-purple-50/70 dark:bg-purple-950/30 border border-purple-200/80 dark:border-purple-800/40">
                  <label className="text-[10px] font-black uppercase tracking-widest text-[#942392] dark:text-purple-300">
                    PASTE COORDINATES (GOOGLE MAPS)
                  </label>
                  <Input
                    value={pasteCoordsInput}
                    onChange={(e) => handlePasteCoordsChange(e.target.value)}
                    placeholder="e.g. 5.3297, 103.1370"
                    className="h-10 rounded-xl text-xs font-mono font-bold bg-white dark:bg-neutral-800 border-purple-300 focus-visible:ring-[#942392]"
                  />
                </div>

                {/* 2. Manual Lat & Lng */}
                <div className="space-y-2">
                  <label className="text-[10px] print:text-[13px] font-black uppercase tracking-widest text-foreground">
                    MANUAL COORDINATES
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={mapLat || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMapLat(val);
                        setPasteCoordsInput(`${val}, ${mapLng}`);
                      }}
                      placeholder="Latitude"
                      className="h-10 rounded-xl text-xs font-mono font-bold border-purple-400 focus-visible:ring-purple-400"
                    />
                    <Input
                      value={mapLng || ""}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMapLng(val);
                        setPasteCoordsInput(`${mapLat}, ${val}`);
                      }}
                      placeholder="Longitude"
                      className="h-10 rounded-xl text-xs font-mono font-bold border-purple-400 focus-visible:ring-purple-400"
                    />
                  </div>

                  <Button
                    type="button"
                    onClick={handleApplyMapLocation}
                    className="w-full h-10 rounded-xl text-xs font-black uppercase tracking-wider text-white bg-[#942392] hover:bg-[#800A7A] shadow-xs flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Apply Location
                  </Button>
                </div>

                {/* 3. Address Preview */}
                <div className="space-y-1.5 pt-2">
                  <label className="text-[10px] print:text-[13px] font-black uppercase tracking-widest text-foreground">
                    ADDRESS / DISPLAY NAME
                  </label>
                  <div
                    className={`p-3 bg-card border rounded-xl shadow-xs text-xs leading-relaxed max-h-24 overflow-y-auto ${
                      mapAddress ? "text-foreground font-medium" : "text-slate-400 dark:text-slate-500 italic"
                    }`}
                  >
                    {mapAddress || "Click on the map or apply coordinates to resolve address"}
                  </div>
                </div>
              </div>

              {/* Bottom Actions */}
              <div className="mt-auto flex items-center gap-2.5 pt-5 border-t border-border/50">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsMapModalOpen(false)}
                  className="shrink-0 h-11 px-4 rounded-xl text-[10px] print:text-[13px] font-black uppercase tracking-wider bg-white dark:bg-neutral-800 cursor-pointer"
                >
                  CANCEL
                </Button>
                <Button
                  type="button"
                  disabled={savingMapCoords}
                  onClick={handleSaveMapCoordinates}
                  className="flex-1 min-w-0 h-11 px-3 rounded-xl bg-[#942392] text-white hover:bg-[#800A7A] text-[10px] print:text-[13px] font-black uppercase tracking-wider shadow-md flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {savingMapCoords ? <Loader2 className="w-4 h-4 shrink-0 animate-spin" /> : <Check className="w-4 h-4 shrink-0" />}
                  <span className="truncate">{savingMapCoords ? "SAVING..." : "SAVE COORDINATES"}</span>
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Multi-mode Geofence Settings Dialog */}
      {selectedBranchForModes && (
        <Dialog open={geofenceModalOpen} onOpenChange={setGeofenceModalOpen}>
          <DialogContent className="max-w-md overflow-hidden [&>button]:text-white [&>button]:hover:text-white/80 border-none shadow-2xl rounded-3xl p-0 gap-0 bg-card">
            <DialogHeader className="bg-[#942392] p-6 m-0 text-left border-b border-white/20">
              <DialogTitle className="text-white font-black uppercase tracking-tight m-0 text-lg">
                Geofence Radius Modes
              </DialogTitle>
              <DialogDescription className="text-xs font-bold uppercase tracking-wider text-white/80 m-0 mt-1">
                {selectedBranchForModes.name} ({selectedBranchForModes.code})
              </DialogDescription>
            </DialogHeader>

            <div className="p-6 space-y-4 text-xs bg-card">
              {/* Mode 1: Normal */}
              <div className="p-3 bg-muted/30 dark:bg-neutral-800/40 rounded-xl border border-border/40 space-y-1">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-foreground">Normal Office Mode</span>
                  <span className="font-mono font-bold text-[#942392]">{selectedBranchForModes.radius || 50}m</span>
                </div>
                <p className="text-[11px] text-muted-foreground">Standard daytime check-in radius (configured in main branch editor).</p>
              </div>

              {/* Mode 2: Night Shift */}
              <div className="p-3 bg-muted/30 dark:bg-neutral-800/40 rounded-xl border border-border/40 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-foreground">
                    Night Shift Mode (8:00 PM – 6:00 AM)
                  </span>
                  <span className="font-mono font-bold text-[#942392]">{nightShiftRadius}m</span>
                </div>
                <Slider
                  value={[nightShiftRadius]}
                  min={50}
                  max={400}
                  step={10}
                  onValueChange={(val) => setNightShiftRadius(val[0])}
                  className="py-1"
                />
                <p className="text-[11px] text-muted-foreground">Accommodates outer lot parking & depot yard vehicle handling.</p>
              </div>

              {/* Mode 3: Emergency */}
              <div className="p-3 bg-muted/30 dark:bg-neutral-800/40 rounded-xl border border-border/40 space-y-2">
                <div className="flex justify-between items-center">
                  <span className="font-bold text-foreground">
                    Emergency / Weather Mode
                  </span>
                  <span className="font-mono font-bold text-[#942392]">{emergencyRadius}m</span>
                </div>
                <Slider
                  value={[emergencyRadius]}
                  min={100}
                  max={1000}
                  step={50}
                  onValueChange={(val) => setEmergencyRadius(val[0])}
                  className="py-1"
                />
                <p className="text-[11px] text-muted-foreground">Temporary extended boundary for monsoon or road closure scenarios.</p>
              </div>

              <div className="border-t border-border/60 pt-4 flex justify-end gap-3">
                <Button type="button" variant="ghost" onClick={() => setGeofenceModalOpen(false)} className="rounded-xl text-xs font-black uppercase">
                  Cancel
                </Button>
                <Button
                  onClick={handleSaveGeofenceModes}
                  disabled={saving}
                  className="rounded-xl px-6 bg-[#942392] hover:bg-[#800A7A] text-white shadow-md text-xs font-black uppercase flex items-center gap-2"
                >
                  {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin mr-1.5" /> : <Check className="w-3.5 h-3.5 mr-1.5" />}
                  Save Radius Policies
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {/* Delete Branch Permanently Modal */}
      <Dialog open={deleteModalOpen} onOpenChange={(open) => !open && setDeleteModalOpen(false)}>
        <DialogContent className="sm:max-w-[425px] overflow-hidden p-0 gap-0 border-0 border-none shadow-2xl rounded-2xl [&>button]:text-white [&>button]:hover:text-white/80 bg-card">
          <DialogHeader className="bg-[#ff0000] p-5 border-b border-red-700/30 text-left">
            <DialogTitle className="text-xl font-black text-white">
              Delete Branch Permanently
            </DialogTitle>
          </DialogHeader>
          <div className="p-5 space-y-4 bg-card">
            <p className="text-sm text-foreground">
              Are you sure you want to delete branch <strong>{branchToDelete?.code} - {branchToDelete ? (formatBranchDisplayName(branchToDelete) || toProperCase(branchToDelete.name || branchToDelete.branch || '')) : ''}</strong>?
            </p>
            <div className="bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 rounded-lg p-3">
              <p className="text-xs text-[#ff0000] font-medium leading-relaxed">
                ⚠️ This action is permanent and cannot be undone or recovered. All employee records associated with this account will be deleted.
              </p>
            </div>
          </div>
          <DialogFooter className="p-5 pt-0 flex items-center justify-end gap-2 bg-card">
            <Button 
              variant="outline" 
              onClick={() => { setDeleteModalOpen(false); setBranchToDelete(null); }}
              disabled={deletingBranch}
            >
              Cancel
            </Button>
            <Button 
              variant="destructive" 
              onClick={handleConfirmDeleteBranch}
              disabled={deletingBranch}
              className="bg-[#ff0000] hover:bg-[#cc0000] text-white"
            >
              {deletingBranch ? "Deleting..." : "Delete Permanently"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
