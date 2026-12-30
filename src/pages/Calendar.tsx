import { sanitizeUrl, safeUrl } from '@/utils/security';
import { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import { format, isSameDay, startOfMonth, endOfMonth, startOfWeek, endOfWeek, eachDayOfInterval, isSameMonth, addMonths, subMonths, isBefore, startOfDay } from "date-fns";
import { ExportDropdown } from "@/components/shared/ExportDropdown";
import { exportToCSV } from "@/utils/export";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { CustomDatePicker, CustomTimePicker } from "@/components/common/TablePagination";
import { useAuth } from "@/contexts/AuthContext";
import { useRole } from "@/contexts/RoleContext";
import { useLocation } from "react-router-dom";
import { API_BASE_URL } from "@/config/api";
import ColorPickerPopover from "@/components/ColorPickerPopover";
import { AnimatedCheckbox } from "@/components/ui/animated-checkbox";
import { toast } from "sonner";

import PageActions from "@/components/layout/PageActions";
import { DeleteConfirmDialog } from "@/components/shared/DeleteConfirmDialog";
import { 
  Plus, 
  MapPin, 
  Clock, 
  FileText, 
  Bell, 
  Calendar as CalendarIcon,
  X,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Download,
  ChevronDown,
  Plane,
  Check,
  Shuffle
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";

// Types
type PersonalNote = {
  id: number;
  date: string;
  note_text: string;
  type: string;
  created_at: string;
};

type Holiday = {
  date: string;
  name: string;
};

type CompanyLeaveEvent = {
  id: number;
  leave_name: string;
  start_date: string;
  end_date: string;
  applies_to: string;
  branch_id: string | null;
  department_id: string | null;
  leave_type: string;
  is_paid: boolean;
};

type AttendanceLog = {
  id: number;
  clock_in: string;
  clock_out: string | null;
  location_in: string;
};

type CustomCategory = {
  id: string;
  name: string;
  color: string;
};

export const getCutiGantiDates = (reason?: string, fallbackTarikh?: string): string[] | null => {
  if (!reason && !fallbackTarikh) return null;
  let dates: string[] = [];
  if (reason) {
    const match = reason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
    if (match) {
      try {
        const rawJson = reason.substring(reason.indexOf('[CUTI_GANTI_DATA:') + 17, reason.lastIndexOf(']]') + 1);
        const rows = JSON.parse(rawJson);
        if (Array.isArray(rows)) {
          dates = rows.map((r: any) => r.tarikhCuti || r.tarikh || r.cutiDate || r.date).filter(Boolean);
        }
      } catch (e) {}
    }
  }
  if (dates.length === 0 && fallbackTarikh) {
    dates = [String(fallbackTarikh).substring(0, 10)];
  }
  return dates.length > 0 ? dates.map(d => String(d).substring(0, 10)) : null;
};

type LeaveRequest = {
  id: number;
  user_id: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason?: string;
  status: string;
  cuti_ganti_tarikh?: string;
};

type OutstationItem = {
  id: number;
  user_id: string;
  destination: string;
  purpose?: string;
  project?: string;
  start_date: string;
  end_date: string;
  status: string;
};

function formatTime12(dateStr: string | null) {
  if (!dateStr) return "-";
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
  } catch {
    return dateStr;
  }
}

function getWorkingHours(clockIn: string, clockOut: string | null) {
  if (!clockOut) return null;
  const start = new Date(clockIn).getTime();
  const end = new Date(clockOut).getTime();
  if (isNaN(start) || isNaN(end) || end <= start) return null;
  const diffMs = end - start;
  const totalMins = Math.floor(diffMs / (1000 * 60));
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  return `${hrs}h ${mins}m`;
}

function getTotalDays(startDateStr: string, endDateStr: string) {
  if (!startDateStr || !endDateStr) return 1;
  const start = new Date(startDateStr.slice(0, 10));
  const end = new Date(endDateStr.slice(0, 10));
  if (isNaN(start.getTime()) || isNaN(end.getTime())) return 1;
  const diffMs = end.getTime() - start.getTime();
  const days = Math.round(diffMs / (1000 * 60 * 60 * 24)) + 1;
  return days > 0 ? days : 1;
}

// Format a date string (yyyy-MM-dd or ISO) to yyyy/MM/dd display
function fmtDate(dateStr: string | undefined | null): string {
  if (!dateStr) return '';
  const d = dateStr.slice(0, 10); // get yyyy-MM-dd
  return d.replace(/-/g, '/');
}

function getLeaveTypeInfo(type: string) {
  const raw = (type || "").trim();
  const t = raw.toLowerCase();
  // Sick / Medical leave (e.g. "Sick Leave", "SICK LEAVE", "Medical Leave", "MC", "Cuti Sakit")
  if (t.includes("sick") || t.includes("medical") || t.includes("sakit") || /\bmc\b/.test(t)) {
    return {
      bg: "bg-amber-500/10 border-l-2 border-amber-500 text-amber-700 dark:text-amber-300",
      pillLabel: "🟡 Sick Leave",
      fullTitle: "Sick Leave (MC)"
    };
  }
  if (t.includes("unpaid")) {
    return {
      bg: "bg-orange-500/10 border-l-2 border-orange-500 text-orange-700 dark:text-orange-300",
      pillLabel: "🟠 Unpaid Leave",
      fullTitle: "Unpaid Leave"
    };
  }
  if (t.includes("replacement") || t.includes("ganti")) {
    return {
      bg: "bg-blue-500/10 border-l-2 border-blue-500 text-blue-700 dark:text-blue-300",
      pillLabel: "🔵 Replacement Leave",
      fullTitle: "Replacement Leave"
    };
  }
  if (t.includes("annual") || t.includes("emergency") || t.includes("tahunan") || t.includes("kecemasan")) {
    return {
      bg: "bg-emerald-500/10 border-l-2 border-emerald-500 text-emerald-700 dark:text-emerald-300",
      pillLabel: "🟢 Annual Leave",
      fullTitle: "Annual Leave (AL)"
    };
  }
  // Any other leave type (Maternity, Compassionate, etc.) — show its real name, never mislabel as Annual
  const label = raw || "Leave";
  return {
    bg: "bg-indigo-500/10 border-l-2 border-indigo-500 text-indigo-700 dark:text-indigo-300",
    pillLabel: `🟣 ${label}`,
    fullTitle: label
  };
}

export default function Calendar() {
  const { user } = useAuth();
  const { role } = useRole();
  const isHR = role === 'hr_admin';
  const location = useLocation();
  const [selectedDate, setSelectedDate] = useState<Date>(new Date());
  const [calendarMonth, setCalendarMonth] = useState<Date>(new Date());
  const [viewMode, setViewMode] = useState<'month' | 'week'>('month');
  const [notes, setNotes] = useState<PersonalNote[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [attendance, setAttendance] = useState<AttendanceLog[]>([]);
  const [companyLeaves, setCompanyLeaves] = useState<CompanyLeaveEvent[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequest[]>([]);
  const [outstations, setOutstations] = useState<OutstationItem[]>([]);

  const [selectedEvent, setSelectedEvent] = useState<PersonalNote | null>(null);
  const [selectedCompanyLeave, setSelectedCompanyLeave] = useState<CompanyLeaveEvent | null>(null);
  const [selectedLeave, setSelectedLeave] = useState<LeaveRequest | null>(null);
  const [selectedOutstation, setSelectedOutstation] = useState<OutstationItem | null>(null);
  const [selectedAttendance, setSelectedAttendance] = useState<AttendanceLog | null>(null);

  // Day Summary popup state
  const [selectedDaySummary, setSelectedDaySummary] = useState<{
    date: Date;
    dateStr: string;
    holidays: typeof holidays;
    companyLeaves: typeof companyLeaves;
    approvedLeaves: typeof leaveRequests;
    outstations: typeof outstations;
    attendance: typeof attendance;
    notes: typeof notes;
  } | null>(null);

  const [activeFilter, setActiveFilter] = useState<string | null>(null);

  const [isAddEventModalOpen, setIsAddEventModalOpen] = useState(false);
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [eventName, setEventName] = useState("");
  const [isAllDay, setIsAllDay] = useState(false);
  const [startDate, setStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [endDate, setEndDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [startTime, setStartTime] = useState("09:00");
  const [endTime, setEndTime] = useState("10:00");
  const [eventLocation, setEventLocation] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [eventType, setEventType] = useState("reminder");
  const [pendingDeleteEvent, setPendingDeleteEvent] = useState<{ id: number; title?: string } | null>(null);
  const [pendingDeleteCompanyLeave, setPendingDeleteCompanyLeave] = useState<{ id: number; title?: string } | null>(null);
  const [deletingCalendarItem, setDeletingCalendarItem] = useState(false);
  const [deleteCalendarError, setDeleteCalendarError] = useState<string | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsAddEventModalOpen(false);
        setEditingEventId(null);
      }
    };

    if (isAddEventModalOpen) {
      window.addEventListener('keydown', handleKeyDown);
    }

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAddEventModalOpen]);

  // Custom Categories State
  const [customCategories, setCustomCategories] = useState<CustomCategory[]>(() => {
    try {
      const saved = localStorage.getItem('calendarCustomCategories');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('calendarCustomCategories', JSON.stringify(customCategories));
  }, [customCategories]);
  const [isAddCategoryOpen, setIsAddCategoryOpen] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [newCategoryColor, setNewCategoryColor] = useState("bg-blue-500");
  const [categoryToDelete, setCategoryToDelete] = useState<CustomCategory | null>(null);
  
  const [deletedDefaultCategories, setDeletedDefaultCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('calendarDeletedDefaults');
      if (saved) return JSON.parse(saved);
    } catch (e) {
      console.error(e);
    }
    return [];
  });

  useEffect(() => {
    localStorage.setItem('calendarDeletedDefaults', JSON.stringify(deletedDefaultCategories));
  }, [deletedDefaultCategories]);

  const [loading, setLoading] = useState(true);

  const CATEGORY_COLORS: Record<string, string> = {
    'bg-red-500': 'bg-red-500/10 border-l-2 border-red-500 text-red-700 dark:text-red-400',
    'bg-orange-500': 'bg-orange-500/10 border-l-2 border-orange-500 text-orange-700 dark:text-orange-400',
    'bg-yellow-500': 'bg-yellow-500/10 border-l-2 border-yellow-500 text-yellow-700 dark:text-yellow-400',
    'bg-green-500': 'bg-green-500/10 border-l-2 border-green-500 text-green-700 dark:text-green-400',
    'bg-blue-500': 'bg-blue-500/10 border-l-2 border-blue-500 text-blue-700 dark:text-blue-400',
    'bg-purple-500': 'bg-purple-500/10 border-l-2 border-purple-500 text-purple-700 dark:text-purple-400',
    'bg-amber-700': 'bg-amber-700/10 border-l-2 border-amber-700 text-amber-900 dark:text-amber-500',
    'bg-slate-800': 'bg-slate-800/10 border-l-2 border-slate-800 text-slate-900 dark:text-slate-300',
  };

  const fetchCalendarData = async () => {
    try {
      const currentUserId = user?.user_id || user?.id;
      if (!currentUserId) return;

      const notesRes = await fetch(`${API_BASE_URL}/api/personal-notes?userId=${currentUserId}`);
      const notesData = await notesRes.json();
      if (notesData.success) setNotes(notesData.notes);

      const holRes = await fetch(`${API_BASE_URL}/api/holidays`);
      const holData = await holRes.json();
      if (holData.success) setHolidays(holData.holidays);

      const attRes = await fetch(`${API_BASE_URL}/api/attendance/history?userId=${currentUserId}&month=all&year=${calendarMonth.getFullYear()}`);
      const attData = await attRes.json();
      if (attData.success) setAttendance(attData.history);

      // Fetch approved leave requests (only personal data for Work Calendar)
      const leaveRes = await fetch(`${API_BASE_URL}/api/leave-requests?userId=${currentUserId}`);
      const leaveData = await leaveRes.json();
      if (leaveData.success) {
        const raw = leaveData.requests || leaveData.leaveRequests || [];
        const userApproved = raw.filter((r: any) => r.status === 'Approved');
        setLeaveRequests(userApproved);
      }

      // Fetch assigned outstations (only personal data for Work Calendar)
      // Pass role=employee so backend filters strictly by user_id
      const outRes = await fetch(`${API_BASE_URL}/api/outstation?user_id=${currentUserId}&role=employee`);
      const outData = await outRes.json();
      if (outData.success && outData.assignments) {
        // Use String() comparison to avoid number vs string type mismatch
        const userOuts = outData.assignments.filter((a: any) => 
          a.status !== 'Cancelled' && 
          (String(a.user_id) === String(currentUserId) || String(a.userId) === String(currentUserId))
        );
        setOutstations(userOuts);
      }

      // Fetch company leaves and filter for this user
      const clRes = await fetch(`${API_BASE_URL}/api/company-leaves`);
      const clData = await clRes.json();
      if (clData.success && clData.leaves) {
        const userBranch = user?.branch || '';
        const userDept = user?.department || '';
        const relevant = clData.leaves.filter((cl: CompanyLeaveEvent) => {
          if (cl.applies_to === 'all') return true;
          if (cl.applies_to === 'branch' && cl.branch_id) {
            return cl.branch_id.split(',').map((s: string) => s.trim()).includes(userBranch);
          }
          if (cl.applies_to === 'department' && cl.department_id) {
            const depts = cl.department_id.split(',').map((s: string) => s.trim());
            const normEmp = userDept.toLowerCase().replace(/\bdepartment\b/g, '').trim();
            return depts.some((d: string) => {
              const normD = d.toLowerCase().replace(/\bdepartment\b/g, '').trim();
              return normEmp === normD || userDept === d;
            });
          }
          return false;
        });
        setCompanyLeaves(relevant);
      }

    } catch (error) {
      console.error("Error fetching calendar data:", error);
      toast.error("Failed to load calendar data.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user) {
      fetchCalendarData();
    }
  }, [user, calendarMonth.getFullYear()]);

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const dateParam = params.get("date");
    if (dateParam) {
      const parsedDate = new Date(dateParam);
      if (!isNaN(parsedDate.getTime())) {
        setSelectedDate(parsedDate);
      }
    }
  }, [location.search]);

  const handleOpenEditEvent = (note: PersonalNote) => {
    const lines = note.note_text.split('\n');
    const title = lines[0] || "";
    const startsLine = lines.find(l => l.startsWith('Starts: '));
    const endsLine = lines.find(l => l.startsWith('Ends: '));
    const timeLine = lines.find(l => l.startsWith('Time: '));
    const locationLine = lines.find(l => l.startsWith('Location: '));
    const descStartIndex = lines.findIndex(
      (l, i) =>
        i > 0 &&
        !l.startsWith('Starts: ') &&
        !l.startsWith('Ends: ') &&
        !l.startsWith('Time: ') &&
        !l.startsWith('Location: ') &&
        l.trim() !== ''
    );
    const description = descStartIndex !== -1 ? lines.slice(descStartIndex).join('\n').trim() : "";

    let parsedStartDate = note.date.slice(0, 10);
    let parsedEndDate = note.date.slice(0, 10);
    let parsedStartTime = "09:00";
    let parsedEndTime = "10:00";
    let parsedAllDay = false;

    if (startsLine && endsLine) {
      const startParts = startsLine.replace('Starts: ', '').split(' ');
      const endParts = endsLine.replace('Ends: ', '').split(' ');
      if (startParts[0]) parsedStartDate = startParts[0];
      if (endParts[0]) parsedEndDate = endParts[0];
      if (startParts[1] === 'All') {
        parsedAllDay = true;
      } else {
        parsedAllDay = false;
        if (startParts[1]) parsedStartTime = startParts[1];
        if (endParts[1] && endParts[1] !== 'All') parsedEndTime = endParts[1];
      }
    } else if (timeLine) {
      const match = timeLine.replace('Time: ', '').match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
      if (match) {
        parsedAllDay = false;
        parsedStartTime = match[1];
        parsedEndTime = match[2];
      } else {
        parsedAllDay = true;
      }
    } else {
      parsedAllDay = true;
    }

    setEditingEventId(note.id);
    setEventName(title);
    setIsAllDay(parsedAllDay);
    setStartDate(parsedStartDate);
    setEndDate(parsedEndDate);
    setStartTime(parsedStartTime);
    setEndTime(parsedEndTime);
    setEventLocation(locationLine ? locationLine.replace('Location: ', '') : "");
    setEventDescription(description);
    setEventType(note.type || "reminder");
    setSelectedEvent(null);
    setIsAddEventModalOpen(true);
  };

  const handleAddEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventName.trim()) {
      toast.error("Event Name is required");
      return;
    }

    // Construct the note text based on form fields
    let finalNoteText = eventName;
    if (startDate || endDate) {
      if (startDate && endDate) {
        if (isAllDay) {
          finalNoteText += `\nStarts: ${startDate} All Day`;
          finalNoteText += `\nEnds: ${endDate} All Day`;
        } else {
          finalNoteText += `\nStarts: ${startDate} ${startTime}`;
          finalNoteText += `\nEnds: ${endDate} ${endTime}`;
        }
      } else if (!isAllDay && (startTime || endTime)) {
        finalNoteText += `\nTime: ${startTime} - ${endTime}`;
      }
    }
    if (eventLocation) {
      finalNoteText += `\nLocation: ${eventLocation}`;
    }
    if (eventDescription) {
      finalNoteText += `\n\n${eventDescription}`;
    }

    try {
      const currentUserId = user?.user_id || user?.id;
      if (!currentUserId) return;

      if (editingEventId !== null) {
        const putRes = await fetch(`${API_BASE_URL}/api/personal-notes/${editingEventId}`, {
          method: "PUT",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            userId: currentUserId,
            date: startDate,
            note_text: finalNoteText,
            type: eventType
          })
        });

        if (putRes.ok) {
          const putData = await putRes.json();
          if (putData.success) {
            setNotes(notes.map(n => n.id === editingEventId ? putData.note : n));
            setEventName("");
            setEventDescription("");
            setEventLocation("");
            setEditingEventId(null);
            setIsAddEventModalOpen(false);
            toast.success("Event updated successfully");
            return;
          }
        }

        // Fallback if PUT route is not yet deployed on remote server: create new and delete old
        const createRes = await fetch(`${API_BASE_URL}/api/personal-notes`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            userId: currentUserId,
            date: startDate,
            note_text: finalNoteText,
            type: eventType
          })
        });
        const createData = await createRes.json();
        if (createData.success) {
          await fetch(`${API_BASE_URL}/api/personal-notes/${editingEventId}?userId=${currentUserId}`, {
            method: "DELETE"
          });
          setNotes(notes.map(n => n.id === editingEventId ? createData.note : n));
          setEventName("");
          setEventDescription("");
          setEventLocation("");
          setEditingEventId(null);
          setIsAddEventModalOpen(false);
          toast.success("Event updated successfully");
        } else {
          toast.error(createData.error || "Failed to update event");
        }
        return;
      }

      const res = await fetch(`${API_BASE_URL}/api/personal-notes`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          userId: currentUserId,
          date: startDate,
          note_text: finalNoteText,
          type: eventType
        })
      });

      const data = await res.json();
      if (data.success) {
        setNotes([...notes, data.note]);
        setEventName("");
        setEventDescription("");
        setEventLocation("");
        setEditingEventId(null);
        setIsAddEventModalOpen(false);
        toast.success("Event added successfully");
      } else {
        toast.error(data.error || "Failed to add event");
      }
    } catch (error) {
      toast.error(editingEventId !== null ? "Failed to update event" : "Failed to add event");
    }
  };

  const handleDeleteNote = async (id: number): Promise<boolean> => {
    setDeletingCalendarItem(true);
    setDeleteCalendarError(null);
    try {
      const currentUserId = user?.user_id || user?.id;
      if (!currentUserId) return false;
      const res = await fetch(`${API_BASE_URL}/api/personal-notes/${id}?userId=${currentUserId}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (data.success) {
        setNotes(notes.filter(n => n.id !== id));
        toast.success("Event deleted");
        return true;
      } else {
        const msg = data.error || "Failed to delete event";
        setDeleteCalendarError(msg);
        toast.error(msg);
        return false;
      }
    } catch (error) {
      setDeleteCalendarError("Failed to delete event. Please try again.");
      toast.error("Failed to delete event");
      return false;
    } finally {
      setDeletingCalendarItem(false);
    }
  };

  const handleDeleteCompanyLeave = async (id: number): Promise<boolean> => {
    setDeletingCalendarItem(true);
    setDeleteCalendarError(null);
    try {
      const res = await fetch(`${API_BASE_URL}/api/company-leaves/${id}`, {
        method: "DELETE"
      });
      const data = await res.json();
      if (data.success) {
        toast.success("Company leave deleted successfully");
        fetchCalendarData();
        return true;
      } else {
        const msg = data.error || "Failed to delete company leave";
        setDeleteCalendarError(msg);
        toast.error(msg);
        return false;
      }
    } catch (error) {
      setDeleteCalendarError("Failed to delete company leave. Please try again.");
      toast.error("Failed to delete company leave");
      return false;
    } finally {
      setDeletingCalendarItem(false);
    }
  };

  // Calendar Grid Logic
  const monthStart = startOfMonth(selectedDate);
  const monthEnd = endOfMonth(monthStart);
  const gridStartDate = startOfWeek(monthStart);
  const gridEndDate = endOfWeek(monthEnd);
  
  const weekViewStart = startOfWeek(selectedDate);
  const weekViewEnd = endOfWeek(selectedDate);
  const weekDaysGrid = eachDayOfInterval({ start: weekViewStart, end: weekViewEnd });

  const calendarDays = eachDayOfInterval({
    start: gridStartDate,
    end: gridEndDate,
  });

  const weekDays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

  const handleExportCalendar = () => {
    const exportData: any[] = [];

    // Add holidays
    holidays
      .filter(holiday => isSameMonth(new Date(holiday.date), selectedDate))
      .forEach(holiday => {
      exportData.push({
        'Event Title': holiday.name,
        'Start Date': format(new Date(holiday.date), "dd/MM/yyyy"),
        'Start Time': 'All Day',
        'End Date': format(new Date(holiday.date), "dd/MM/yyyy"),
        'End Time': 'All Day',
        'Category': 'Holiday',
        'Location': '-',
        'Notes': '-'
      });
    });

    // Add notes
    notes
      .filter(note => isSameMonth(new Date(note.date), selectedDate))
      .forEach(note => {
      const lines = note.note_text.split('\n');
      const title = lines[0];
      const startsLine = lines.find(l => l.startsWith('Starts: '));
      const endsLine = lines.find(l => l.startsWith('Ends: '));
      const timeLine = lines.find(l => l.startsWith('Time: '));
      const locationLine = lines.find(l => l.startsWith('Location: '));
      const descStartIndex = lines.findIndex((l, i) => i > 0 && !l.startsWith('Starts: ') && !l.startsWith('Ends: ') && !l.startsWith('Time: ') && !l.startsWith('Location: ') && l.trim() !== '');
      const description = descStartIndex !== -1 ? lines.slice(descStartIndex).join('\n').trim() : '-';

      let startDate = format(new Date(note.date), "dd/MM/yyyy");
      let endDate = format(new Date(note.date), "dd/MM/yyyy");
      let startTime = '-';
      let endTime = '-';

      if (startsLine && endsLine) {
        const modalStarts = startsLine.replace('Starts: ', '');
        const modalEnds = endsLine.replace('Ends: ', '');
        const startParts = modalStarts.split(' ');
        const endParts = modalEnds.split(' ');
        
        try {
          startDate = startParts[0] ? format(new Date(startParts[0]), "dd/MM/yyyy") : startDate;
          endDate = endParts[0] ? format(new Date(endParts[0]), "dd/MM/yyyy") : endDate;

          if (startParts[1] === 'All' && startParts[2] === 'Day') {
            startTime = 'All Day';
            endTime = 'All Day';
          } else if (startParts[1] && endParts[1]) {
            startTime = format(new Date(`2000-01-01T${startParts[1]}`), "hh:mm a");
            endTime = format(new Date(`2000-01-01T${endParts[1]}`), "hh:mm a");
          }
        } catch(e) {}
      } else if (timeLine) {
        const modalTime = timeLine.replace('Time: ', '');
        const match = modalTime.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
        if (match) {
          try {
            startTime = format(new Date(`2000-01-01T${match[1]}`), "hh:mm a");
            endTime = format(new Date(`2000-01-01T${match[2]}`), "hh:mm a");
          } catch(e) {}
        } else {
          startTime = modalTime;
          endTime = modalTime;
        }
      }

      let categoryName = note.type.charAt(0).toUpperCase() + note.type.slice(1);
      const customCat = customCategories.find(c => c.id === note.type);
      if (customCat) categoryName = customCat.name;
      if (note.type.startsWith('custom-') && !customCat) categoryName = 'Note';

      exportData.push({
        'Event Title': title,
        'Start Date': startDate,
        'Start Time': startTime,
        'End Date': endDate,
        'End Time': endTime,
        'Category': categoryName,
        'Location': locationLine ? locationLine.replace('Location: ', '') : '-',
        'Notes': description
      });
    });

    exportToCSV(exportData, 'Calendar_Events');
  };

  const parseEventTime = (note: PersonalNote, targetDateStr: string) => {
    const noteDate = note.date.split('T')[0];
    const lines = note.note_text.split('\n');
    const startsLine = lines.find(l => l.startsWith('Starts: '));
    const endsLine = lines.find(l => l.startsWith('Ends: '));
    const timeLine = lines.find(l => l.startsWith('Time: '));

    let startMins = 0;
    let endMins = 60;
    let start = noteDate;
    let end = noteDate;
    let isAllDay = false;

    if (startsLine && endsLine) {
      const modalStarts = startsLine.replace('Starts: ', '');
      const modalEnds = endsLine.replace('Ends: ', '');
      const startParts = modalStarts.split(' ');
      const endParts = modalEnds.split(' ');
      
      if (startParts[0]) start = startParts[0];
      if (endParts[0]) end = endParts[0];
      
      if (targetDateStr >= start && targetDateStr <= end) {
         if (startParts[1] === 'All' && startParts[2] === 'Day') {
           isAllDay = true;
         } else if (startParts[1]) {
            const s = startParts[1].split(':');
            startMins = parseInt(s[0]) * 60 + parseInt(s[1]);
            if (endParts[1] && endParts[1] !== 'All') {
              const e = endParts[1].split(':');
              endMins = parseInt(e[0]) * 60 + parseInt(e[1]);
            } else {
              endMins = startMins + 60;
            }
         }
      } else {
         return null;
      }
    } else if (timeLine && noteDate === targetDateStr) {
       const match = timeLine.replace('Time: ', '').match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
       if (match) {
          const s = match[1].split(':');
          const e = match[2].split(':');
          startMins = parseInt(s[0]) * 60 + parseInt(s[1]);
          endMins = parseInt(e[0]) * 60 + parseInt(e[1]);
       } else {
         isAllDay = true; 
       }
    } else if (noteDate === targetDateStr) {
       isAllDay = true;
    } else {
       return null;
    }

    if (!isAllDay) {
       if (targetDateStr > start) startMins = 0;
       if (targetDateStr < end) endMins = 24 * 60;
    }

    return { startMins, endMins, isAllDay };
  };

  return (
    <div className="w-full min-h-screen pb-12">
      
      {/* HEADER / TOP BAR */}
      
      
      <PageActions>
        <div className="flex items-center gap-3">
          <ExportDropdown 
            onExportCSV={handleExportCalendar} 
            onExportPDF={() => window.print()} 
          />
          <Button 
            onClick={() => {
              setEditingEventId(null);
              setEventName("");
              setEventLocation("");
              setEventDescription("");
              setIsAllDay(false);
              setStartDate(format(selectedDate, "yyyy-MM-dd"));
              setEndDate(format(selectedDate, "yyyy-MM-dd"));
              setIsAddEventModalOpen(true);
            }}
            className="bg-[#FFFE00] hover:bg-[#E6E500] text-[#942392] border-2 border-[#942392] gap-2 font-bold px-6 shadow-sm shadow-[#FFFE00]/20"
          >
            Create
          </Button>
        </div>
      </PageActions>


      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        
        {/* LEFT COLUMN: Sidebar Calendar & Events */}
        <div className="lg:col-span-3 space-y-6">
          
          <Card className="border-border/50 bg-card overflow-hidden rounded-[16px] shadow-sm">
            <div className="p-4">
              <CalendarComponent
                mode="single"
                selected={selectedDate}
                onSelect={(d) => {
                  const target = d || new Date();
                  setSelectedDate(target);
                  setCalendarMonth(target);
                }}
                month={calendarMonth}
                onMonthChange={(m) => setCalendarMonth(m)}
                className="w-full"
                classNames={{
                  months: "w-full",
                  month: "w-full space-y-4",
                  caption: "flex justify-center pt-1 relative items-center mb-4",
                  caption_label: "text-sm font-bold",
                  nav: "space-x-1 flex items-center",
                  nav_button: "h-7 w-7 bg-transparent p-0 opacity-50 hover:opacity-100",
                  nav_button_previous: "absolute left-1",
                  nav_button_next: "absolute right-1",
                  table: "w-full border-collapse space-y-1",
                  head_row: "flex w-full justify-between mb-2",
                  head_cell: "text-foreground rounded-md w-9 font-bold text-[11px] uppercase",
                  row: "flex w-full mt-2 justify-between",
                  cell: "text-center text-sm p-0 relative [&:has([aria-selected])]:bg-[#FFFE00]/10 first:[&:has([aria-selected])]:rounded-l-md last:[&:has([aria-selected])]:rounded-r-md focus-within:relative focus-within:z-20",
                  day: "h-9 w-9 p-0 font-medium aria-selected:opacity-100 hover:bg-muted rounded-md transition-all",
                  day_selected: "bg-[#FFFE00] text-[#942392] border-2 border-[#942392] hover:bg-[#E6E500] hover:text-[#942392] focus:bg-[#FFFE00] focus:text-[#942392]",
                  day_today: "bg-[#942392]/10 text-[#942392] font-bold",
                  day_outside: "text-foreground opacity-50",
                  day_disabled: "text-foreground opacity-50",
                  day_range_middle: "aria-selected:bg-accent aria-selected:text-accent-foreground",
                  day_hidden: "invisible",
                }}
              />
            </div>
          </Card>


          <Card className="border-border/50 bg-card overflow-hidden rounded-[16px] shadow-sm">
            <div className="p-5">
              <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-2">
                  <h3 className="font-bold text-foreground">Event Categories</h3>
                  {activeFilter && (
                    <button 
                      onClick={() => setActiveFilter(null)}
                      className="text-[10px] uppercase tracking-wider font-bold text-[#942392] bg-[#942392]/10 hover:bg-[#942392]/20 px-2 py-0.5 rounded-md transition-colors"
                    >
                      Show All
                    </button>
                  )}
                </div>
                <button 
                  onClick={() => setIsAddCategoryOpen(true)}
                  className="w-6 h-6 flex items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 transition-colors"
                  aria-label="Add Category"
                >
                  <Plus className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-xs text-foreground mb-4">Click to filter, or add an event to calendar</p>
              <div className="space-y-3">
                {!deletedDefaultCategories.includes('note') && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'note' ? null : 'note')}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'note' ? 'bg-blue-500/20 text-blue-700 dark:text-blue-400 border border-blue-500/30' : 'bg-blue-500/5 text-blue-700 dark:text-blue-400 hover:bg-blue-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-blue-500 border border-blue-600/20" /> Notes
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'note' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete({ id: 'note', name: 'Notes', color: 'bg-blue-500' });
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === 'note' ? 'text-blue-700/60 hover:text-red-500 hover:bg-blue-500/10' : 'opacity-0 group-hover:opacity-100 text-blue-700/60 hover:text-red-500 hover:bg-blue-500/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {!deletedDefaultCategories.includes('reminder') && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'reminder' ? null : 'reminder')}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'reminder' ? 'bg-yellow-500/20 text-yellow-700 dark:text-yellow-400 border border-yellow-500/30' : 'bg-yellow-500/5 text-yellow-700 dark:text-yellow-400 hover:bg-yellow-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-yellow-500 border border-yellow-600/20" /> Reminders
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'reminder' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete({ id: 'reminder', name: 'Reminders', color: 'bg-yellow-500' });
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === 'reminder' ? 'text-yellow-700/60 hover:text-red-500 hover:bg-yellow-500/10' : 'opacity-0 group-hover:opacity-100 text-yellow-700/60 hover:text-red-500 hover:bg-yellow-500/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {!deletedDefaultCategories.includes('meeting') && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'meeting' ? null : 'meeting')}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'meeting' ? 'bg-green-500/20 text-green-700 dark:text-green-400 border border-green-500/30' : 'bg-green-500/5 text-green-700 dark:text-green-400 hover:bg-green-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-green-500 border border-green-600/20" /> Meetings
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'meeting' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete({ id: 'meeting', name: 'Meetings', color: 'bg-green-500' });
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === 'meeting' ? 'text-green-700/60 hover:text-red-500 hover:bg-green-500/10' : 'opacity-0 group-hover:opacity-100 text-green-700/60 hover:text-red-500 hover:bg-green-500/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {!deletedDefaultCategories.includes('holiday') && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'holiday' ? null : 'holiday')}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'holiday' ? 'bg-red-500/20 text-red-700 dark:text-red-400 border border-red-500/30' : 'bg-red-500/5 text-red-700 dark:text-red-400 hover:bg-red-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-red-500 border border-red-600/20" /> Holidays
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'holiday' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete({ id: 'holiday', name: 'Holidays', color: 'bg-red-500' });
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === 'holiday' ? 'text-red-700/60 hover:text-red-500 hover:bg-red-500/10' : 'opacity-0 group-hover:opacity-100 text-red-700/60 hover:text-red-500 hover:bg-red-500/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {!deletedDefaultCategories.includes('attendance') && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'attendance' ? null : 'attendance')}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'attendance' ? 'bg-[#942392]/20 text-[#942392] dark:text-[#a000c7] border border-[#942392]/30' : 'bg-[#942392]/5 text-[#942392] dark:text-[#a000c7] hover:bg-[#942392]/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-[#942392] border border-[#942392]/20" /> Attendance
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'attendance' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete({ id: 'attendance', name: 'Attendance', color: 'bg-[#942392]' });
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === 'attendance' ? 'text-[#942392]/60 hover:text-red-500 hover:bg-[#942392]/10' : 'opacity-0 group-hover:opacity-100 text-[#942392]/60 hover:text-red-500 hover:bg-[#942392]/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
                {companyLeaves.length > 0 && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'company_leave' ? null : 'company_leave')}
                    className={`flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'company_leave' ? 'bg-purple-500/20 text-purple-700 dark:text-purple-400 border border-purple-500/30' : 'bg-purple-500/5 text-purple-700 dark:text-purple-400 hover:bg-purple-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-purple-500 border border-purple-600/20" /> Company Leave
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'company_leave' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                    </div>
                  </div>
                )}
                {leaveRequests.length > 0 && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'leave' ? null : 'leave')}
                    className={`flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'leave' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30' : 'bg-emerald-500/5 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-emerald-500 border border-emerald-600/20" /> Approved Leave
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'leave' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                    </div>
                  </div>
                )}
                {outstations.length > 0 && (
                  <div 
                    onClick={() => setActiveFilter(activeFilter === 'outstation' ? null : 'outstation')}
                    className={`flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === 'outstation' ? 'bg-pink-500/20 text-pink-700 dark:text-pink-400 border border-pink-500/30' : 'bg-pink-500/5 text-pink-700 dark:text-pink-400 hover:bg-pink-500/10'}`}>
                    <div className="flex items-center gap-3">
                      <span className="w-3 h-3 rounded-full bg-pink-500 border border-pink-600/20" /> Outstation
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === 'outstation' && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                    </div>
                  </div>
                )}
                {customCategories.map(cat => (
                  <div 
                    key={cat.id}
                    onClick={() => setActiveFilter(activeFilter === cat.id ? null : cat.id)}
                    className={`group flex items-center justify-between px-4 py-2.5 rounded-lg font-bold text-sm cursor-pointer transition-colors ${activeFilter === cat.id ? 'bg-muted border border-border' : 'hover:bg-muted/50'}`}
                  >
                    <div className="flex items-center gap-3">
                      <span 
                        className={`w-3 h-3 rounded-full ${cat.color.startsWith('#') ? '' : cat.color}`}
                        style={cat.color.startsWith('#') ? { backgroundColor: cat.color } : undefined}
                      /> {cat.name}
                    </div>
                    <div className="flex items-center gap-1">
                      {activeFilter === cat.id && <X className="w-4 h-4 opacity-50 hover:opacity-100" />}
                      <button 
                        onClick={(e) => {
                          e.stopPropagation();
                          setCategoryToDelete(cat);
                        }}
                        className={`p-1 rounded transition-all ${activeFilter === cat.id ? 'text-foreground hover:text-red-500 hover:bg-black/5 dark:hover:bg-white/10' : 'opacity-0 group-hover:opacity-100 text-foreground hover:text-red-500 hover:bg-black/5 dark:hover:bg-white/10'}`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              {isAddCategoryOpen && (
                <div className="mt-4 p-5 bg-card rounded-2xl border border-border/70 space-y-5 animate-in fade-in zoom-in-95 duration-200 shadow-md">
                  <div className="space-y-1.5">
                    <label className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Category Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Project Launch"
                      className="w-full bg-background border border-border rounded-xl px-3.5 py-2 text-sm focus:outline-none focus:border-[#942392] focus:ring-1 focus:ring-[#942392] transition-all font-medium"
                      value={newCategoryName}
                      onChange={e => setNewCategoryName(e.target.value)}
                      autoFocus
                    />
                  </div>
                  
                  <div className="space-y-4">
                    {/* Preset Colours */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <label className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Preset Colours</label>
                        <span className="text-[10px] font-bold text-foreground">8 Swatches</span>
                      </div>
                      <div className="flex flex-wrap gap-2 items-center">
                        {Object.entries(CATEGORY_COLORS).map(([colorKey, colorMeta]) => {
                          const isSelected = newCategoryColor === colorKey;
                          return (
                            <button 
                              key={colorKey}
                              type="button"
                              onClick={() => setNewCategoryColor(colorKey)}
                              className={`w-8 h-8 rounded-full cursor-pointer transition-transform hover:scale-110 flex items-center justify-center shadow-xs ${colorKey} ${isSelected ? 'ring-2 ring-offset-2 ring-[#942392] scale-105' : 'opacity-85 hover:opacity-100'}`}
                              title={colorKey}
                            >
                              {isSelected && <Check className="w-4 h-4 text-white drop-shadow-sm" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Custom & Random Colour */}
                    <div className="space-y-2 pt-3 border-t border-border/60">
                      <label className="text-[10px] font-semibold text-foreground uppercase tracking-wider">Custom & Random Colour</label>
                      <div className="flex items-center gap-3">
                        <ColorPickerPopover
                          color={newCategoryColor.startsWith('#') ? newCategoryColor : (undefined || '#942392')}
                          onChange={(hex) => setNewCategoryColor(hex)}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const randomHex = '#' + Math.floor(Math.random() * 16777215).toString(16).padStart(6, '0').toUpperCase();
                            setNewCategoryColor(randomHex);
                          }}
                          className="flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-extrabold text-[#942392] dark:text-purple-300 bg-[#942392]/10 hover:bg-[#942392]/20 rounded-xl border border-[#942392]/20 transition-all shadow-2xs cursor-pointer"
                        >
                          <Shuffle className="w-3.5 h-3.5" />
                          <span>🎲 Random Colour</span>
                        </button>
                      </div>
                    </div>

                    {/* Selected Colour Info Display (HEX, RGB, HSV) */}
                    {(() => {
                      const activeHex = newCategoryColor.startsWith('#') 
                        ? newCategoryColor.toUpperCase() 
                        : (undefined || '#942392');
                      
                      const cleanHex = activeHex.replace('#', '');
                      const r = parseInt(cleanHex.slice(0, 2), 16) || 0;
                      const g = parseInt(cleanHex.slice(2, 4), 16) || 0;
                      const b = parseInt(cleanHex.slice(4, 6), 16) || 0;
                      
                      const rN = r/255, gN = g/255, bN = b/255;
                      const max = Math.max(rN, gN, bN), min = Math.min(rN, gN, bN);
                      const d = max - min;
                      let h = 0, s = max === 0 ? 0 : d / max, v = max;
                      if (max !== min) {
                        switch (max) {
                          case rN: h = (gN - bN) / d + (gN < bN ? 6 : 0); break;
                          case gN: h = (bN - rN) / d + 2; break;
                          case bN: h = (rN - gN) / d + 4; break;
                        }
                        h /= 6;
                      }
                      const hDeg = Math.round(h * 360);
                      const sPct = Math.round(s * 100);
                      const vPct = Math.round(v * 100);

                      return (
                        <div className="bg-slate-50 dark:bg-slate-900/60 rounded-xl p-2.5 border border-border/60 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2.5">
                            <div 
                              className="w-4 h-4 rounded-full border border-black/10 shadow-xs" 
                              style={{ backgroundColor: activeHex }} 
                            />
                            <div className="flex flex-wrap items-center gap-2.5 font-mono font-bold text-foreground text-[10px]">
                              <div><span className="text-foreground font-sans text-[10px]">HEX:</span> {activeHex}</div>
                              <div><span className="text-foreground font-sans text-[10px]">RGB:</span> {r}, {g}, {b}</div>
                              <div><span className="text-foreground font-sans text-[10px]">HSV:</span> {hDeg}°, {sPct}%, {vPct}%</div>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* 24px Gap & Action Buttons */}
                  <div className="flex items-center justify-end gap-3 pt-6 border-t border-border/60">
                    <button 
                      type="button"
                      onClick={() => setIsAddCategoryOpen(false)} 
                      className="px-4 py-2 text-xs font-bold text-foreground hover:bg-muted hover:text-foreground rounded-xl transition-colors cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button 
                      type="button"
                      onClick={() => {
                        if (newCategoryName.trim()) {
                          setCustomCategories([...customCategories, { id: `custom-${Date.now()}`, name: newCategoryName.trim(), color: newCategoryColor }]);
                          setIsAddCategoryOpen(false);
                          setNewCategoryName("");
                        }
                      }}
                      className="px-5 py-2 text-xs font-black bg-[#942392] text-white rounded-xl shadow-md hover:bg-[#6A0085] transition-all hover:scale-[1.02] active:scale-[0.98] cursor-pointer"
                    >
                      Add Category
                    </button>
                  </div>
                </div>
              )}
            </div>
          </Card>

        </div>

        {/* RIGHT COLUMN: MAIN CALENDAR GRID */}
        <div className="lg:col-span-9 flex flex-col h-[800px] bg-card border border-border/60 rounded-[16px] shadow-sm overflow-hidden">
          
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between p-3.5 sm:p-4 border-b border-border/60 gap-3">
            {/* Left section: Title & Navigation: < Month Year > Today */}
            <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4">
              <div className="flex items-center gap-1.5 sm:gap-2">
                <Button 
                  variant="outline" 
                  size="icon" 
                  className="h-8 w-8 rounded-lg bg-muted/30 hover:bg-muted/60 border border-border/50 shrink-0" 
                  onClick={() => {
                    const newD = viewMode === 'week' ? new Date(selectedDate.getTime() - 7 * 24 * 60 * 60 * 1000) : subMonths(selectedDate, 1);
                    setSelectedDate(newD);
                    setCalendarMonth(newD);
                  }}
                  title="Previous"
                >
                  <ChevronLeft className="w-4 h-4" />
                </Button>

                <h2 className="text-base sm:text-xl font-bold text-foreground text-center tracking-tight min-w-[130px] sm:min-w-[170px] px-1 select-none">
                  {viewMode === 'week' ? `${format(weekViewStart, "MMM d")} - ${format(weekViewEnd, "MMM d, yyyy")}` : format(selectedDate, "MMMM yyyy")}
                </h2>

                <Button 
                  variant="outline" 
                  size="icon" 
                  className="h-8 w-8 rounded-lg bg-muted/30 hover:bg-muted/60 border border-border/50 shrink-0" 
                  onClick={() => {
                    const newD = viewMode === 'week' ? new Date(selectedDate.getTime() + 7 * 24 * 60 * 60 * 1000) : addMonths(selectedDate, 1);
                    setSelectedDate(newD);
                    setCalendarMonth(newD);
                  }}
                  title="Next"
                >
                  <ChevronRight className="w-4 h-4" />
                </Button>

                <Button 
                  variant="outline" 
                  size="sm" 
                  className="h-8 px-3 text-xs font-bold bg-muted/30 hover:bg-muted/60 border border-border/50 shrink-0 ml-1" 
                  onClick={() => {
                    const today = new Date();
                    setSelectedDate(today);
                    setCalendarMonth(today);
                  }}
                >
                  Today
                </Button>
              </div>

              {/* Mobile View Toggle (aligned right on top row) */}
              <div className="flex sm:hidden items-center bg-muted/40 rounded-lg p-0.5 border border-border/50 shrink-0 self-start">
                <button 
                  onClick={() => setViewMode('month')}
                  className={`px-3 py-1 rounded-md text-xs font-bold shadow-xs transition-colors ${viewMode === 'month' ? 'bg-[#FFFE00] text-[#942392] border-2 border-[#942392]' : 'text-foreground hover:text-foreground'}`}>Month</button>
                <button 
                  onClick={() => setViewMode('week')}
                  className={`px-3 py-1 rounded-md text-xs font-bold shadow-xs transition-colors ${viewMode === 'week' ? 'bg-[#FFFE00] text-[#942392] border-2 border-[#942392]' : 'text-foreground hover:text-foreground'}`}>Week</button>
              </div>
            </div>

            {/* Desktop View Toggle (aligned right) */}
            <div className="hidden sm:flex items-center bg-muted/40 rounded-lg p-1 border border-border/50 shrink-0">
              <button 
                onClick={() => setViewMode('month')}
                className={`px-5 py-1.5 rounded-md text-sm font-bold shadow-sm transition-colors ${viewMode === 'month' ? 'bg-[#FFFE00] text-[#942392] border-2 border-[#942392]' : 'text-foreground hover:text-foreground'}`}>Month</button>
              <button 
                onClick={() => setViewMode('week')}
                className={`px-5 py-1.5 rounded-md text-sm font-bold shadow-sm transition-colors ${viewMode === 'week' ? 'bg-[#FFFE00] text-[#942392] border-2 border-[#942392]' : 'text-foreground hover:text-foreground'}`}>Week</button>
            </div>
          </div>
          
          {viewMode === 'month' ? (
            <>
              <div className="grid grid-cols-7 border-b border-border/60 bg-[#942392] divide-x divide-white/20">
                {weekDays.map(day => (
                  <div key={day} className="py-3 text-center text-xs font-bold text-white uppercase tracking-wider">
                    {day}
                  </div>
                ))}
              </div>
              
              <div className="flex-1 overflow-y-auto overflow-x-hidden min-h-0 bg-border/60"><div className="grid grid-cols-7 gap-px auto-rows-[minmax(120px,auto)]">
                {calendarDays.map((day, i) => {
                  const isCurrentMonth = isSameMonth(day, selectedDate);
                  const dayStr = format(day, 'yyyy-MM-dd');
                  
                  const isNoteActiveOnDate = (note: PersonalNote, targetDateStr: string) => {
                    const parsed = parseEventTime(note, targetDateStr);
                    return parsed !== null;
                  };

                  const dayNotes = notes.filter(n => isNoteActiveOnDate(n, dayStr) && (!activeFilter || activeFilter === n.type));
                  const dayHolidays = holidays.filter(h => h.date === dayStr && (!activeFilter || activeFilter === 'holiday'));
                  const dayAttendance = attendance.filter(a => a.clock_in && format(new Date(a.clock_in), 'yyyy-MM-dd') === dayStr && (!activeFilter || activeFilter === 'attendance'));
                  const dayCompanyLeaves = companyLeaves.filter(cl => {
                    const start = cl.start_date?.split('T')[0] || cl.start_date;
                    const end = cl.end_date?.split('T')[0] || cl.end_date;
                    return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'company_leave' || activeFilter === 'leave');
                  });
                  const dayApprovedLeaves = leaveRequests.filter(l => {
                    const start = l.start_date?.split('T')[0] || l.start_date;
                    const end = l.end_date?.split('T')[0] || l.end_date;
                    const isReplacement = l.leave_type && (l.leave_type.toUpperCase().includes('REPLACEMENT') || l.leave_type.toUpperCase().includes('GANTI'));
                    if (isReplacement) {
                      const cgDates = getCutiGantiDates(l.reason, l.cuti_ganti_tarikh);
                      if (cgDates && cgDates.length > 0) {
                        return cgDates.includes(dayStr) && (!activeFilter || activeFilter === 'leave');
                      }
                    }
                    return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'leave');
                  });
                  const dayOutstations = outstations.filter(o => {
                    const start = o.start_date?.split('T')[0] || o.start_date;
                    const end = o.end_date?.split('T')[0] || o.end_date;
                    return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'outstation');
                  });
                  
                  const today = isSameDay(day, new Date());
                  const isPast = isBefore(day, startOfDay(new Date())) && !today;

                  let cellBg = "bg-card";
                  let textCol = "text-foreground";
                  
                  if (today) {
                    cellBg = "bg-[#DBC5E1] dark:bg-[#942392]/20 dark:ring-1 dark:ring-[#942392]";
                    textCol = "text-[#942392] dark:text-purple-300 font-bold";
                  } else if (!isCurrentMonth) {
                    cellBg = "bg-slate-50/50 dark:bg-slate-900/50";
                    textCol = "text-foreground opacity-50";
                  } else if (isPast) {
                    cellBg = "bg-card opacity-80";
                    textCol = "text-foreground dark:text-foreground";
                  }

                  const handleDayClick = () => {
                    setSelectedDaySummary({
                      date: day,
                      dateStr: dayStr,
                      holidays: dayHolidays,
                      companyLeaves: dayCompanyLeaves,
                      approvedLeaves: dayApprovedLeaves,
                      outstations: dayOutstations,
                      attendance: dayAttendance,
                      notes: dayNotes,
                    });
                  };

                  return (
                    <div 
                      key={i} 
                      onClick={handleDayClick}
                      className={`p-1.5 flex flex-col min-h-0 transition-all cursor-pointer ${cellBg} ${!today && isCurrentMonth ? 'hover:bg-muted/30' : ''} hover:ring-2 hover:ring-inset hover:ring-[#942392]/40`}
                    >
                      <div className={`text-right mb-1.5 p-1 text-[12px] font-bold ${textCol}`}>
                        {format(day, 'd')}
                      </div>
                      
                      <div className="flex-1 overflow-y-auto min-h-0 space-y-1.5 no-scrollbar px-0.5">
                        
                        {/* 1. Holidays */}
                        {dayHolidays.map((h, idx) => (
                          <div key={`hol-${idx}`} className="px-2 py-1 rounded-[4px] bg-red-500/10 border-l-2 border-red-500 text-[11px] font-bold text-red-700 dark:text-red-400 truncate shadow-sm">
                            {h.name}
                          </div>
                        ))}

                        {/* 2. Company Leaves */}
                        {dayCompanyLeaves.map((cl, idx) => (
                          <div
                            key={`cl-${idx}`}
                            onClick={(e) => { e.stopPropagation(); setSelectedCompanyLeave(cl); }}
                            className="px-2 py-1 rounded-[4px] bg-purple-500/10 border-l-2 border-purple-500 text-[11px] font-bold text-purple-700 dark:text-purple-400 truncate shadow-sm cursor-pointer hover:bg-purple-500/20 transition-colors uppercase"
                            title={`${cl.leave_name} (${cl.leave_type})`}
                          >
                            🟣 {cl.leave_name}
                          </div>
                        ))}

                        {/* 3. Approved Leaves */}
                        {dayApprovedLeaves.map((l, idx) => {
                          const info = getLeaveTypeInfo(l.leave_type);
                          return (
                            <div
                              key={`leave-${idx}`}
                              onClick={(e) => { e.stopPropagation(); setSelectedLeave(l); }}
                              className={`px-2 py-1 rounded-[4px] text-[11px] font-bold truncate shadow-sm cursor-pointer hover:brightness-95 transition-colors ${info.bg}`}
                              title={`${info.fullTitle}${l.reason ? `: ${l.reason}` : ''}`}
                            >
                              {info.pillLabel}{l.reason ? ` · ${l.reason}` : ''}
                            </div>
                          );
                        })}

                        {/* 4. Outstations */}
                        {dayOutstations.map((o, idx) => (
                          <div
                            key={`out-${idx}`}
                            onClick={(e) => { e.stopPropagation(); setSelectedOutstation(o); }}
                            className="px-2 py-1 rounded-[4px] bg-pink-500/10 border-l-2 border-pink-500 text-[11px] font-bold text-pink-700 dark:text-pink-300 truncate shadow-sm cursor-pointer hover:bg-pink-500/20 transition-colors"
                            title={`Outstation: ${o.destination}`}
                          >
                            ✈️ {o.destination}
                          </div>
                        ))}
                        
                        {/* 5. Attendance */}
                        {dayAttendance.map((a, idx) => {
                          const inStr = formatTime12(a.clock_in);
                          const outStr = a.clock_out ? formatTime12(a.clock_out) : '-';
                          return (
                            <div
                              key={`att-${idx}`}
                              onClick={(e) => { e.stopPropagation(); setSelectedAttendance(a); }}
                              className="px-2 py-1 rounded-[4px] bg-[#942392]/10 border-l-2 border-[#942392] text-[11px] font-bold text-[#942392] dark:text-purple-400 truncate shadow-sm cursor-pointer hover:bg-[#942392]/20 transition-colors"
                            >
                              In: {inStr} · Out: {outStr}
                            </div>
                          )
                        })}

                        {/* Notes, Reminders, Meetings */}
                        {dayNotes.map((note) => {
                          const isReminder = note.type === 'reminder';
                          const isMeeting = note.type === 'meeting';
                          const customCat = customCategories.find(c => c.id === note.type);
                          
                          let colorClass = 'bg-blue-500/10 border-l-2 border-blue-500 text-blue-700 dark:text-blue-400';
                          let colorStyle: React.CSSProperties | undefined = undefined;
                          if (isReminder) colorClass = 'bg-yellow-500/10 border-l-2 border-yellow-500 text-yellow-700 dark:text-yellow-400';
                          if (isMeeting) colorClass = 'bg-green-500/10 border-l-2 border-green-500 text-green-700 dark:text-green-400';
                          if (customCat) {
                            if (customCat.color.startsWith('#')) {
                              colorClass = 'border-l-2 font-bold';
                              colorStyle = {
                                backgroundColor: `${customCat.color}22`,
                                borderLeftColor: customCat.color,
                                color: customCat.color,
                              };
                            } else {
                              colorClass = CATEGORY_COLORS[customCat.color] || colorClass;
                            }
                          }
                          
                          // Extract title (first line) for pill
                          const title = note.note_text.split('\n')[0];

                          return (
                            <div 
                              key={note.id} 
                              onClick={(e) => { e.stopPropagation(); setSelectedEvent(note); }}
                              className={`px-2 py-1 rounded-[4px] text-[11px] font-bold truncate shadow-sm relative group cursor-pointer hover:brightness-95 ${colorClass}`}
                              style={colorStyle}
                            >
                              {title}
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
              </div>
              </>
            ) : (
              <div className="flex flex-col flex-1 bg-card overflow-hidden">
              {/* Week Header */}
              <div className="flex border-b border-border/60 bg-[#942392] text-white">
                <div className="w-16 flex-shrink-0 border-r border-white/20" />
                <div className="flex-1 grid grid-cols-7 divide-x divide-white/20">
                  {weekDaysGrid.map(day => (
                    <div key={day.toString()} className="py-2 text-center flex flex-col items-center justify-center">
                      <span className="text-xs font-semibold opacity-80 uppercase tracking-wider">{format(day, 'EEE')}</span>
                      <span className="text-sm sm:text-lg font-bold">{format(day, 'd')}</span>
                    </div>
                  ))}
                </div>
              </div>
              
              {/* All-Day Events Row */}
              <div className="flex border-b border-border/60 bg-muted/10 shrink-0 min-h-[40px]">
                <div className="w-16 flex-shrink-0 border-r border-border/60 p-2 text-[10px] font-semibold text-foreground text-center flex flex-col justify-center">
                  All Day
                </div>
                <div className="flex-1 grid grid-cols-7 divide-x divide-border/60">
                  {weekDaysGrid.map(day => {
                    const dayStr = format(day, 'yyyy-MM-dd');
                    const dayHolidays = holidays.filter(h => h.date === dayStr && (!activeFilter || activeFilter === 'holiday'));
                    const dayCompanyLeaves = companyLeaves.filter(cl => {
                      const start = cl.start_date?.split('T')[0] || cl.start_date;
                      const end = cl.end_date?.split('T')[0] || cl.end_date;
                      return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'company_leave');
                    });
                    const dayApprovedLeaves = leaveRequests.filter(l => {
                      const start = l.start_date?.split('T')[0] || l.start_date;
                      const end = l.end_date?.split('T')[0] || l.end_date;
                      return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'leave');
                    });
                    const dayOutstations = outstations.filter(o => {
                      const start = o.start_date?.split('T')[0] || o.start_date;
                      const end = o.end_date?.split('T')[0] || o.end_date;
                      return dayStr >= start && dayStr <= end && (!activeFilter || activeFilter === 'outstation');
                    });
                    const dayAllDayNotes = notes.filter(n => {
                       if (activeFilter && activeFilter !== n.type) return false;
                       const parsed = parseEventTime(n, dayStr);
                       return parsed && parsed.isAllDay;
                    });
                    
                    return (
                      <div key={`allday-${day.toISOString()}`} className="p-1 space-y-1">
                        {dayHolidays.map((h, idx) => (
                          <div key={`hol-${idx}`} className="px-1.5 py-0.5 rounded-[4px] bg-red-500/10 border-l-2 border-red-500 text-[10px] font-bold text-red-700 dark:text-red-400 truncate shadow-sm leading-tight">
                            {h.name}
                          </div>
                        ))}
                        {dayCompanyLeaves.map((cl, idx) => (
                          <div
                            key={`cl-${idx}`}
                            onClick={() => setSelectedCompanyLeave(cl)}
                            className="px-1.5 py-0.5 rounded-[4px] bg-purple-500/10 border-l-2 border-purple-500 text-[10px] font-bold text-purple-700 dark:text-purple-400 truncate shadow-sm cursor-pointer hover:bg-purple-500/20 transition-colors leading-tight uppercase"
                            title={`${cl.leave_name} (${cl.leave_type})`}
                          >
                            🏢 {cl.leave_name}
                          </div>
                        ))}
                        {dayApprovedLeaves.map((l, idx) => {
                          const info = getLeaveTypeInfo(l.leave_type);
                          return (
                            <div
                              key={`leave-${idx}`}
                              onClick={(e) => { e.stopPropagation(); setSelectedLeave(l); }}
                              className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-bold truncate shadow-sm cursor-pointer hover:brightness-95 transition-colors leading-tight ${info.bg}`}
                              title={`${info.fullTitle}${l.reason ? `: ${l.reason}` : ''}`}
                            >
                              {info.pillLabel}
                            </div>
                          );
                        })}
                        {dayOutstations.map((o, idx) => (
                          <div
                            key={`out-${idx}`}
                            onClick={(e) => { e.stopPropagation(); setSelectedOutstation(o); }}
                            className="px-1.5 py-0.5 rounded-[4px] bg-pink-500/10 border-l-2 border-pink-500 text-[10px] font-bold text-pink-700 dark:text-pink-300 truncate shadow-sm cursor-pointer hover:bg-pink-500/20 transition-colors leading-tight"
                            title={`Outstation: ${o.destination}`}
                          >
                            ✈️ {o.destination}
                          </div>
                        ))}
                        {dayAllDayNotes.map((note) => {
                          const isReminder = note.type === 'reminder';
                          const isMeeting = note.type === 'meeting';
                          const customCat = customCategories.find(c => c.id === note.type);
                          
                          let colorClass = 'bg-blue-500/10 border-l-2 border-blue-500 text-blue-[#942392] dark:text-blue-400';
                          let colorStyle: React.CSSProperties | undefined = undefined;
                          if (isReminder) colorClass = 'bg-yellow-500/10 border-l-2 border-yellow-500 text-yellow-700 dark:text-yellow-400';
                          if (isMeeting) colorClass = 'bg-green-500/10 border-l-2 border-green-500 text-green-700 dark:text-green-400';
                          if (customCat) {
                            if (customCat.color.startsWith('#')) {
                              colorClass = 'border-l-2 font-bold';
                              colorStyle = {
                                backgroundColor: `${customCat.color}22`,
                                borderLeftColor: customCat.color,
                                color: customCat.color,
                              };
                            } else {
                              colorClass = CATEGORY_COLORS[customCat.color] || colorClass;
                            }
                          }
                          
                          const title = note.note_text.split('\n')[0];
                          return (
                            <div 
                              key={note.id} 
                              onClick={(e) => { e.stopPropagation(); setSelectedEvent(note); }}
                              className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-bold truncate shadow-sm cursor-pointer hover:brightness-95 leading-tight ${colorClass}`}
                              style={colorStyle}
                            >
                              {title}
                            </div>
                          )
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
              
              {/* Time Grid */}
              <div className="flex-1 overflow-y-auto">
                <div className="flex relative" style={{ height: `${24 * 60}px` }}>
                  {/* Time Labels */}
                  <div className="w-16 flex-shrink-0 border-r border-border/60 bg-card z-10 relative">
                    {Array.from({ length: 24 }).map((_, i) => (
                      <div key={i} className="h-[60px] relative border-b border-border/30">
                        {i > 0 && (
                          <span className="absolute -top-2.5 right-2 text-[10px] font-semibold text-foreground">
                            {format(new Date().setHours(i, 0, 0, 0), 'HH:mm')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                  
                  {/* Day Columns */}
                  <div className="flex-1 grid grid-cols-7 divide-x divide-border/60 relative bg-slate-50/30 dark:bg-slate-900/10">
                    {/* Horizontal Grid lines */}
                    <div className="absolute inset-0 pointer-events-none">
                      {Array.from({ length: 24 }).map((_, i) => (
                        <div key={i} className="h-[60px] border-b border-border/30" />
                      ))}
                    </div>
                    
                    {weekDaysGrid.map(day => {
                      const dayStr = format(day, 'yyyy-MM-dd');
                      const dayAttendance = attendance.filter(a => a.clock_in && format(new Date(a.clock_in), 'yyyy-MM-dd') === dayStr && (!activeFilter || activeFilter === 'attendance'));
                      const dayTimedNotes = notes.filter(n => {
                        if (activeFilter && activeFilter !== n.type) return false;
                        const parsed = parseEventTime(n, dayStr);
                        return parsed && !parsed.isAllDay;
                      });
                      
                      return (
                        <div key={`col-${day.toISOString()}`} className="relative h-full">
                          {/* Timed Notes */}
                          {dayTimedNotes.map((note) => {
                            const parsed = parseEventTime(note, dayStr);
                            if (!parsed) return null;
                            const { startMins, endMins } = parsed;
                            const height = Math.max(endMins - startMins, 20); // Minimum 20px height
                            
                            const isReminder = note.type === 'reminder';
                            const isMeeting = note.type === 'meeting';
                            const customCat = customCategories.find(c => c.id === note.type);
                            
                            let colorClass = 'bg-blue-500/10 border-l-[3px] border-blue-500 text-blue-700 dark:text-blue-400';
                            let solidBg = 'bg-blue-100';
                            let colorStyle: React.CSSProperties | undefined = undefined;
                            if (isReminder) { colorClass = 'bg-yellow-500/10 border-l-[3px] border-yellow-500 text-yellow-800 dark:text-yellow-400'; solidBg = 'bg-yellow-100'; }
                            if (isMeeting) { colorClass = 'bg-green-500/10 border-l-[3px] border-green-500 text-green-800 dark:text-green-400'; solidBg = 'bg-green-100'; }
                            if (customCat) {
                              if (customCat.color.startsWith('#')) {
                                colorClass = 'border-l-[3px] font-bold';
                                colorStyle = {
                                  backgroundColor: `${customCat.color}22`,
                                  borderLeftColor: customCat.color,
                                  color: customCat.color,
                                };
                              } else if (CATEGORY_COLORS[customCat.color]) {
                                const baseClass = CATEGORY_COLORS[customCat.color];
                                colorClass = baseClass.replace('border-l-2', 'border-l-[3px]');
                                solidBg = 'bg-muted';
                              }
                            }
                            
                            const title = note.note_text.split('\n')[0];
                            const timeStr = `${Math.floor(startMins / 60).toString().padStart(2, '0')}:${(startMins % 60).toString().padStart(2, '0')} - ${Math.floor(endMins / 60).toString().padStart(2, '0')}:${(endMins % 60).toString().padStart(2, '0')}`;
                            
                            return (
                              <div 
                                key={note.id}
                                onClick={(e) => { e.stopPropagation(); setSelectedEvent(note); }}
                                className={`absolute left-[2%] right-[2%] rounded-sm shadow-sm cursor-pointer hover:brightness-95 overflow-hidden flex flex-col p-1.5 ${colorClass}`}
                                style={{ top: `${startMins}px`, height: `${height}px`, ...colorStyle }}
                              >
                                <span className="text-[10px] font-bold leading-tight">{title}</span>
                                {height >= 40 && (
                                  <span className="text-[9px] opacity-80 font-semibold mt-0.5">{timeStr}</span>
                                )}
                              </div>
                            );
                          })}

                          {/* Attendance - with clock in and clock out */}
                          {dayAttendance.map((a, idx) => {
                            const d = new Date(a.clock_in);
                            const startMins = d.getHours() * 60 + d.getMinutes();
                            const inStr = formatTime12(a.clock_in);
                            const outStr = a.clock_out ? formatTime12(a.clock_out) : null;
                            const workingHrs = getWorkingHours(a.clock_in, a.clock_out);
                            // Calculate height: from clock-in to clock-out (or at least 48px)
                            let blockHeight = 48;
                            if (a.clock_out) {
                              const dOut = new Date(a.clock_out);
                              const endMins = dOut.getHours() * 60 + dOut.getMinutes();
                              blockHeight = Math.max(endMins - startMins, 48);
                            }
                            return (
                              <div 
                                key={`att-${idx}`}
                                onClick={(e) => { e.stopPropagation(); setSelectedAttendance(a); }}
                                className="absolute left-[2%] right-[2%] rounded-sm bg-[#942392]/10 border-l-[3px] border-[#942392] shadow-sm cursor-pointer hover:bg-[#942392]/20 transition-colors overflow-hidden flex flex-col p-1.5"
                                style={{ top: `${startMins}px`, height: `${blockHeight}px` }}
                              >
                                <span className="text-[10px] font-bold text-[#942392] dark:text-purple-400 leading-tight truncate">🟢 Present</span>
                                <span className="text-[9px] text-[#942392]/80 dark:text-purple-400/80 font-semibold leading-tight truncate">In: {inStr}</span>
                                {outStr && blockHeight >= 60 && (
                                  <span className="text-[9px] text-[#942392]/80 dark:text-purple-400/80 font-semibold leading-tight truncate">Out: {outStr}</span>
                                )}
                                {workingHrs && blockHeight >= 80 && (
                                  <span className="text-[9px] text-[#942392]/60 dark:text-purple-400/60 font-semibold leading-tight">⏱ {workingHrs}</span>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Add New Event / Edit Event Modal Overlay */}
      {isAddEventModalOpen && createPortal(
        <div 
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in transition-all duration-300"
          onClick={() => { setIsAddEventModalOpen(false); setEditingEventId(null); }}
        >
          <div 
            className="bg-card w-full max-w-md rounded-2xl shadow-2xl border-0 overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between p-5 border-b border-slate-200 dark:border-slate-700 bg-[#942392]">
              <h3 className="font-bold text-lg text-white">{editingEventId !== null ? "Edit Event" : "Add New Event"}</h3>
              <button 
                onClick={() => { setIsAddEventModalOpen(false); setEditingEventId(null); }} 
                className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-white/20 text-white transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            
            <form onSubmit={handleAddEvent} className="p-5 space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider">Event Name</label>
                <input
                  type="text"
                  required
                  className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-[#FFFE00] focus:ring-1 focus:ring-[#FFFE00] transition-all"
                  value={eventName}
                  onChange={e => setEventName(e.target.value)}
                  placeholder="e.g. Design System Review"
                />
              </div>

              <div className="flex items-center gap-2.5">
                <AnimatedCheckbox 
                  id="allDay" 
                  checked={isAllDay} 
                  onChange={e => setIsAllDay(e.target.checked)} 
                  color="#942392"
                  size={18}
                />
                <label htmlFor="allDay" className="text-sm font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">All day</label>
              </div>

              <div className="space-y-3">
                <div className="flex items-center gap-4">
                  <label className="w-16 text-xs font-semibold text-foreground uppercase tracking-wider">Starts</label>
                  <div className="flex-1 flex gap-2">
                    <div className="relative flex-1">
                      <CustomDatePicker
                        value={startDate}
                        onChange={setStartDate}
                        className="w-full"
                      />
                    </div>
                    {!isAllDay && (
                      <div className="relative flex-1">
                        <CustomTimePicker
                          value={startTime}
                          onChange={setStartTime}
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-4">
                  <label className="w-16 text-xs font-semibold text-foreground uppercase tracking-wider">Ends</label>
                  <div className="flex-1 flex gap-2">
                    <div className="relative flex-1">
                      <CustomDatePicker
                        value={endDate}
                        onChange={setEndDate}
                        className="w-full"
                      />
                    </div>
                    {!isAllDay && (
                      <div className="relative flex-1">
                        <CustomTimePicker
                          value={endTime}
                          onChange={setEndTime}
                          className="w-full"
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider">Event Location</label>
                <div className="relative">
                  <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-foreground" />
                  <input
                    type="text"
                    className="w-full bg-background border border-border rounded-xl pl-10 pr-4 py-2.5 text-sm text-foreground focus:outline-none focus:border-[#FFFE00] focus:ring-1 focus:ring-[#FFFE00] transition-all"
                    value={eventLocation}
                    onChange={e => setEventLocation(e.target.value)}
                    placeholder="e.g. Meeting Room A or Google Meet link"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground uppercase tracking-wider">Descriptions</label>
                <textarea
                  className="w-full bg-background border border-border rounded-xl px-4 py-3 text-sm text-foreground focus:outline-none focus:border-[#FFFE00] focus:ring-1 focus:ring-[#FFFE00] transition-all min-h-[100px] resize-none"
                  value={eventDescription}
                  onChange={e => setEventDescription(e.target.value)}
                  placeholder="Add any additional details or context here..."
                />
              </div>

              <div className="flex items-center gap-4 pt-4 border-t border-slate-200 dark:border-slate-700">
                <div className="flex-1">
                  <select 
                    className="w-full bg-background border border-border rounded-xl px-4 py-2.5 text-sm font-semibold text-foreground focus:outline-none focus:border-[#FFFE00] focus:ring-1 focus:ring-[#FFFE00] transition-all"
                    value={eventType}
                    onChange={e => setEventType(e.target.value)}
                  >
                    <option value="reminder">Reminder</option>
                    <option value="note">Note</option>
                    <option value="meeting">Meeting</option>
                    {customCategories.map(cat => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                </div>
                <Button type="button" variant="ghost" onClick={() => { setIsAddEventModalOpen(false); setEditingEventId(null); }} className="font-bold">
                  Cancel
                </Button>
                <Button type="submit" className="bg-[#FFFE00] hover:bg-[#E6E500] text-[#942392] border-2 border-[#942392] font-bold px-6 shadow-md shadow-[#FFFE00]/20">
                  {editingEventId !== null ? "Save Changes" : "Add Event"}
                </Button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Event Details Modal */}
      {selectedEvent && (() => {
        const lines = selectedEvent.note_text.split('\n');
        const modalEventName = lines[0];
        const startsLine = lines.find(l => l.startsWith('Starts: '));
        const endsLine = lines.find(l => l.startsWith('Ends: '));
        const timeLine = lines.find(l => l.startsWith('Time: '));
        const locationLine = lines.find(l => l.startsWith('Location: '));
        const descStartIndex = lines.findIndex((l, i) => i > 0 && !l.startsWith('Starts: ') && !l.startsWith('Ends: ') && !l.startsWith('Time: ') && !l.startsWith('Location: ') && l.trim() !== '');
        const modalDescription = descStartIndex !== -1 ? lines.slice(descStartIndex).join('\n').trim() : '';

        const modalStarts = startsLine ? startsLine.replace('Starts: ', '') : '';
        const modalEnds = endsLine ? endsLine.replace('Ends: ', '') : '';
        const modalTime = timeLine ? timeLine.replace('Time: ', '') : '';
        const modalLocation = locationLine ? locationLine.replace('Location: ', '') : '';

        // Helper to format duration
        let durationDisplay: string | null = null;
        let finalTimeDisplay = modalTime || '';
        let finalDateDisplay = format(new Date(selectedEvent.date), "dd MMM yyyy (EEEE)");

        try {
          if (modalStarts && modalEnds) {
            const startParts = modalStarts.split(' ');
            const endParts = modalEnds.split(' ');
            if (startParts[0] === endParts[0]) {
              finalDateDisplay = format(new Date(startParts[0]), "dd MMM yyyy (EEEE)");
              if (startParts[1] === 'All' && startParts[2] === 'Day') {
                finalTimeDisplay = 'All Day';
              } else {
                const st = format(new Date(`2000-01-01T${startParts[1]}`), "hh:mm a");
                const et = format(new Date(`2000-01-01T${endParts[1]}`), "hh:mm a");
                finalTimeDisplay = `${st} - ${et}`;
                const startMins = parseInt(startParts[1].split(':')[0]) * 60 + parseInt(startParts[1].split(':')[1]);
                const endMins = parseInt(endParts[1].split(':')[0]) * 60 + parseInt(endParts[1].split(':')[1]);
                let diff = endMins - startMins;
                if (diff < 0) diff += 24 * 60;
                const h = Math.floor(diff / 60);
                const m = diff % 60;
                if (h > 0 && m > 0) durationDisplay = `${h} hour${h > 1 ? 's' : ''} ${m} min`;
                else if (h > 0) durationDisplay = `${h} hour${h > 1 ? 's' : ''}`;
                else if (m > 0) durationDisplay = `${m} min`;
              }
            } else {
              finalDateDisplay = `${format(new Date(startParts[0]), "dd MMM yyyy")} - ${format(new Date(endParts[0]), "dd MMM yyyy")}`;
              if (startParts[1] !== 'All') {
                 const st = format(new Date(`2000-01-01T${startParts[1]}`), "hh:mm a");
                 const et = format(new Date(`2000-01-01T${endParts[1]}`), "hh:mm a");
                 finalTimeDisplay = `${st} - ${et}`;
              } else {
                 finalTimeDisplay = 'All Day';
              }
            }
          } else if (modalTime) {
            const match = modalTime.match(/(\d{2}:\d{2})\s*-\s*(\d{2}:\d{2})/);
            if (match) {
               const st = format(new Date(`2000-01-01T${match[1]}`), "hh:mm a");
               const et = format(new Date(`2000-01-01T${match[2]}`), "hh:mm a");
               finalTimeDisplay = `${st} - ${et}`;
               const startMins = parseInt(match[1].split(':')[0]) * 60 + parseInt(match[1].split(':')[1]);
               const endMins = parseInt(match[2].split(':')[0]) * 60 + parseInt(match[2].split(':')[1]);
               let diff = endMins - startMins;
               if (diff < 0) diff += 24 * 60;
               const h = Math.floor(diff / 60);
               const m = diff % 60;
               if (h > 0 && m > 0) durationDisplay = `${h} hour${h > 1 ? 's' : ''} ${m} min`;
               else if (h > 0) durationDisplay = `${h} hour${h > 1 ? 's' : ''}`;
               else if (m > 0) durationDisplay = `${m} min`;
            }
          }
        } catch(e) {
          // ignore parsing errors
        }

        const renderLocation = (text: string) => {
          const urlRegex = /(https?:\/\/[^\s]+)/g;
          const parts = text.split(urlRegex);
          return parts.map((part, i) => {
            if (part.match(urlRegex)) {
              return <a key={i} href={sanitizeUrl(part, { allowExternal: true })} target="_blank" rel="noopener noreferrer" className="text-[#942392] hover:underline font-medium">{part}</a>;
            }
            return <span key={i}>{part}</span>;
          });
        };

        // Find category name
        let categoryName = selectedEvent.type.charAt(0).toUpperCase() + selectedEvent.type.slice(1);
        const customCat = customCategories.find(c => c.id === selectedEvent.type);
        if (customCat) categoryName = customCat.name;
        // Fallback for missing custom category
        if (selectedEvent.type.startsWith('custom-') && !customCat) categoryName = 'Note';

        // Header background & category pill colors based on Event Category
        let headerBgClass = "bg-[#942392]";
        let headerBgStyle: React.CSSProperties | undefined = undefined;
        let tagColorClass = "bg-white/95 text-[#942392]";
        let tagColorStyle: React.CSSProperties | undefined = undefined;

        if (selectedEvent.type === 'reminder') {
          headerBgClass = "bg-amber-500";
          tagColorClass = "bg-white/95 text-amber-800";
        } else if (selectedEvent.type === 'note') {
          headerBgClass = "bg-blue-500";
          tagColorClass = "bg-white/95 text-blue-700";
        } else if (selectedEvent.type === 'meeting') {
          headerBgClass = "bg-green-500";
          tagColorClass = "bg-white/95 text-green-700";
        } else if (selectedEvent.type === 'holiday') {
          headerBgClass = "bg-red-500";
          tagColorClass = "bg-white/95 text-red-700";
        } else if (selectedEvent.type === 'attendance') {
          headerBgClass = "bg-[#942392]";
          tagColorClass = "bg-white/95 text-[#942392]";
        } else if (customCat) {
          if (customCat.color.startsWith('#')) {
            headerBgClass = "";
            headerBgStyle = { backgroundColor: customCat.color };
            tagColorClass = "bg-white/95";
            tagColorStyle = { color: customCat.color };
          } else {
            headerBgClass = customCat.color;
            if (CATEGORY_COLORS[customCat.color]) {
              const textMatch = CATEGORY_COLORS[customCat.color].match(/text-\S+/);
              tagColorClass = `bg-white/95 ${textMatch ? textMatch[0] : 'text-slate-800'}`;
            }
          }
        }

        return createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in transition-all duration-300" onClick={() => setSelectedEvent(null)}>
            <div 
              className="w-full max-w-[380px] rounded-2xl shadow-2xl border-0 overflow-hidden animate-in zoom-in-95 duration-200 bg-card"
              onClick={e => e.stopPropagation()}
            >
              {/* Header with category background & identical separator line */}
              <div 
                className={`flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3.5 border-b border-slate-200 dark:border-slate-700 ${headerBgClass}`}
                style={headerBgStyle}
              >
                <div className="flex items-center gap-2.5">
                  <h3 className="font-bold text-base text-white tracking-tight">Event Details</h3>
                  <span 
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold shadow-xs ${tagColorClass}`}
                    style={tagColorStyle}
                  >
                    {categoryName}
                  </span>
                </div>
                <button 
                  onClick={() => setSelectedEvent(null)} 
                  className="w-7 h-7 flex items-center justify-center rounded-full hover:bg-white/20 text-white transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Body */}
              <div className="p-4 sm:p-5">
                <div className="mb-4">
                  <h3 className="text-base sm:text-lg font-bold text-slate-900 dark:text-slate-100 leading-snug">{modalEventName}</h3>
                </div>

                <div className="flex flex-col">
                  {/* DATE ROW */}
                  <div className="flex gap-3 pb-3">
                    <CalendarIcon className="w-4 h-4 mt-0.5 text-[#942392] shrink-0" strokeWidth={2} />
                    <div className="flex flex-col">
                      <span className="text-[10px] text-foreground font-bold uppercase tracking-wider mb-0.5">Date</span>
                      <span className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 font-semibold">{finalDateDisplay}</span>
                    </div>
                  </div>
                  
                  {/* TIME ROW */}
                  {finalTimeDisplay && (
                    <div className="flex gap-3 pb-3">
                      <Clock className="w-4 h-4 mt-0.5 text-[#942392] shrink-0" strokeWidth={2} />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-foreground font-bold uppercase tracking-wider mb-0.5">Time</span>
                        <span className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 font-semibold">{finalTimeDisplay}</span>
                        {durationDisplay && <span className="text-[11px] text-foreground font-medium mt-0.5">({durationDisplay})</span>}
                      </div>
                    </div>
                  )}

                  {/* LOCATION ROW */}
                  {modalLocation && (
                    <div className="flex gap-3 pb-3">
                      <MapPin className="w-4 h-4 mt-0.5 text-[#942392] shrink-0" strokeWidth={2} />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-foreground font-bold uppercase tracking-wider mb-0.5">Location</span>
                        <div className="text-xs sm:text-sm text-slate-900 dark:text-slate-100 font-semibold">{renderLocation(modalLocation)}</div>
                      </div>
                    </div>
                  )}

                  {/* DESCRIPTION ROW */}
                  {modalDescription && (
                    <div className="flex gap-3 pb-1">
                      <FileText className="w-4 h-4 mt-0.5 text-[#942392] shrink-0" strokeWidth={2} />
                      <div className="flex flex-col">
                        <span className="text-[10px] text-foreground font-bold uppercase tracking-wider mb-0.5">Description</span>
                        <span className="text-xs sm:text-sm text-slate-800 dark:text-slate-200 font-medium whitespace-pre-wrap leading-relaxed">{modalDescription}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Footer with identical separator line & Edit button at left-most in line with Delete and Close */}
              <div className="flex items-center justify-between px-4 py-3 sm:px-5 sm:py-3 border-t border-slate-200 dark:border-slate-700 bg-card">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => handleOpenEditEvent(selectedEvent)}
                  className="h-8 text-xs font-semibold px-4 rounded-lg border-[#942392]/30 text-[#942392] hover:bg-[#942392]/10 hover:text-[#942392] dark:border-purple-500/40 dark:text-purple-300"
                >
                  Edit
                </Button>
                <div className="flex items-center gap-2 sm:gap-2.5">
                  <Button 
                    size="sm"
                    variant="outline" 
                    onClick={() => {
                      setDeleteCalendarError(null);
                      setPendingDeleteEvent({
                        id: selectedEvent.id,
                        title: selectedEvent.title || selectedEvent.event_name || "Calendar Event",
                      });
                    }} 
                    className="h-8 text-xs font-semibold px-3.5 rounded-lg border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                  >
                    Delete
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setSelectedEvent(null)} className="h-8 text-xs font-semibold px-3.5 rounded-lg border-slate-300 text-slate-700 hover:bg-slate-50 dark:bg-slate-900/50 dark:border-slate-700 dark:text-slate-200">
                    Close
                  </Button>
                </div>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Delete Category Confirmation Modal */}
      {categoryToDelete && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in transition-all duration-300" onClick={() => setCategoryToDelete(null)}>
          <div 
            className="w-full max-w-sm rounded-2xl shadow-2xl border-0 bg-card overflow-hidden animate-in zoom-in-95 duration-200"
            onClick={e => e.stopPropagation()}
          >
            <div className="p-6 pb-4 bg-red-50 dark:bg-red-950/30">
              <div className="w-12 h-12 rounded-full bg-red-100 flex items-center justify-center">
                <Trash2 className="w-6 h-6 text-red-600" />
              </div>
            </div>
            <div className="p-6 pt-4">
              <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mb-2">Delete Category?</h3>
              <p className="text-sm text-foreground mb-6">
                Are you sure you want to delete <span className="font-bold text-slate-700">"{categoryToDelete.name}"</span>? Any existing events assigned to this category will be changed to "Notes".
              </p>
              <div className="flex gap-3 justify-end">
                <Button 
                  variant="outline" 
                  onClick={() => setCategoryToDelete(null)}
                  className="font-semibold"
                >
                  Cancel
                </Button>
                <Button 
                  variant="destructive"
                  onClick={() => {
                    // Update notes state to move events to 'note' category
                    setNotes(notes.map(note => note.type === categoryToDelete.id ? { ...note, type: 'note' } : note));
                    
                    // Remove category from state
                    if (['note', 'reminder', 'meeting', 'holiday', 'attendance'].includes(categoryToDelete.id)) {
                      setDeletedDefaultCategories([...deletedDefaultCategories, categoryToDelete.id]);
                    } else {
                      setCustomCategories(customCategories.filter(c => c.id !== categoryToDelete.id));
                    }
                    
                    // Reset active filter if deleting currently active category
                    if (activeFilter === categoryToDelete.id) {
                      setActiveFilter(null);
                    }
                    
                    setCategoryToDelete(null);
                    toast.success("Category deleted");
                  }}
                  className="font-semibold bg-red-600 hover:bg-red-700"
                >
                  Delete
                </Button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Company Leave Detail Modal */}
      {selectedCompanyLeave && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300" onClick={() => setSelectedCompanyLeave(null)}>
          <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border-0" onClick={e => e.stopPropagation()}>
            {/* Header */}
            <div className="bg-gradient-to-r from-[#5e0080] via-[#942392] to-purple-500 px-6 py-5">
              <div className="flex items-start justify-between">
                <div>
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-2xl">🏢</span>
                    <span className="text-xs font-semibold text-purple-100 uppercase tracking-wide bg-white/20 px-2 py-0.5 rounded-full">
                      {selectedCompanyLeave.leave_type || 'Company Leave'}
                    </span>
                  </div>
                  <h2 className="text-xl font-bold text-white uppercase">{selectedCompanyLeave.leave_name}</h2>
                </div>
                <button onClick={() => setSelectedCompanyLeave(null)} className="text-white/70 hover:text-white transition-colors mt-1">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="px-6 py-5 space-y-4">
              {/* Date Range */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center shrink-0">
                  <CalendarIcon className="w-4 h-4 text-purple-600" />
                </div>
                <div>
                  <p className="text-xs text-foreground font-medium uppercase tracking-wide">Date</p>
                  {(() => {
                    const start = selectedCompanyLeave.start_date?.split('T')[0];
                    const end = selectedCompanyLeave.end_date?.split('T')[0];
                    const startD = new Date(start);
                    const endD = new Date(end);
                    const totalDays = Math.round((endD.getTime() - startD.getTime()) / (1000*60*60*24)) + 1;
                    const fmt = (d: Date) => d.toLocaleDateString('en-MY', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });
                    return (
                      <div>
                        <p className="font-semibold text-foreground">
                          {start === end ? fmt(startD) : `${fmt(startD)} – ${fmt(endD)}`}
                        </p>
                        <p className="text-sm text-purple-600 dark:text-purple-400 font-medium mt-0.5">
                          {totalDays} day{totalDays !== 1 ? 's' : ''} leave
                        </p>
                      </div>
                    );
                  })()}
                </div>
              </div>

              {/* Applies To */}
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center shrink-0">
                  <span className="text-purple-600 text-sm">👥</span>
                </div>
                <div>
                  <p className="text-xs text-foreground font-medium uppercase tracking-wide">Applies To</p>
                  <p className="font-semibold text-foreground capitalize">
                    {selectedCompanyLeave.applies_to === 'all' ? 'All Staff' :
                     selectedCompanyLeave.applies_to === 'branch' ? `Branch: ${selectedCompanyLeave.branch_id}` :
                     `Department: ${selectedCompanyLeave.department_id}`}
                  </p>
                </div>
              </div>

              {/* Paid / Unpaid */}
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg bg-purple-500/10 flex items-center justify-center shrink-0">
                  <span className="text-purple-600 text-sm">💰</span>
                </div>
                <div>
                  <p className="text-xs text-foreground font-medium uppercase tracking-wide">Leave Pay</p>
                  <span className={`inline-flex items-center gap-1 text-sm font-semibold px-2.5 py-0.5 rounded-full ${selectedCompanyLeave.is_paid ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'}`}>
                    {selectedCompanyLeave.is_paid ? '✓ Paid Leave' : '✗ Unpaid Leave'}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-6 pb-5 flex gap-3">
              {role === 'hr_admin' && (
                <Button 
                  onClick={() => {
                    setDeleteCalendarError(null);
                    setPendingDeleteCompanyLeave({
                      id: selectedCompanyLeave.id,
                      title: selectedCompanyLeave.leave_name || "Company Leave",
                    });
                  }} 
                  className="w-1/3 bg-red-500 hover:bg-red-600 text-white font-semibold"
                >
                  Delete
                </Button>
              )}
              <Button 
                onClick={() => setSelectedCompanyLeave(null)} 
                className={`${role === 'hr_admin' ? 'w-2/3' : 'w-full'} bg-purple-600 hover:bg-purple-700 text-white font-semibold`}
              >
                Close
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Leave Request Detail Modal */}
      {selectedLeave && (() => {
        const startStr = fmtDate(selectedLeave.start_date);
        const endStr = fmtDate(selectedLeave.end_date);
        const totalDays = getTotalDays(selectedLeave.start_date.slice(0, 10), selectedLeave.end_date.slice(0, 10));
        return createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300" onClick={() => setSelectedLeave(null)}>
            <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border-0" onClick={e => e.stopPropagation()}>
              <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-6 py-5 text-white">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-semibold text-emerald-100 uppercase tracking-wide bg-white/20 px-2.5 py-0.5 rounded-full">Approved Leave</span>
                    <h2 className="text-xl font-bold text-white mt-1">{selectedLeave.leave_type}</h2>
                  </div>
                  <button onClick={() => setSelectedLeave(null)} className="text-white/70 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4">
                <div className="flex items-start gap-3">
                  <CalendarIcon className="w-4 h-4 text-emerald-600 mt-1" />
                  <div>
                    <p className="text-xs text-foreground font-medium uppercase tracking-wide">Duration</p>
                    <p className="font-semibold text-foreground">{startStr} → {endStr} <span className="ml-2 text-xs font-bold text-emerald-600 dark:text-emerald-400">Total day: {totalDays} day{totalDays > 1 ? 's' : ''}</span></p>
                  </div>
                </div>
                {selectedLeave.reason && (
                  <div className="flex items-start gap-3">
                    <FileText className="w-4 h-4 text-emerald-600 mt-1" />
                    <div>
                      <p className="text-xs text-foreground font-medium uppercase tracking-wide">Reason</p>
                      <p className="font-semibold text-foreground">{selectedLeave.reason}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-center gap-3">
                  <Badge className="bg-emerald-100 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300">
                    🟢 Status: Approved
                  </Badge>
                </div>
              </div>
              <div className="px-6 pb-5 flex justify-end">
                <Button onClick={() => setSelectedLeave(null)} className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold">Close</Button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Outstation Detail Modal */}
      {selectedOutstation && (() => {
        const startStr = fmtDate(selectedOutstation.start_date);
        const endStr = fmtDate(selectedOutstation.end_date);
        const totalDays = getTotalDays(selectedOutstation.start_date.slice(0, 10), selectedOutstation.end_date.slice(0, 10));
        const headerTitle = selectedOutstation.project || selectedOutstation.purpose || selectedOutstation.destination;
        return createPortal(
          <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300" onClick={() => setSelectedOutstation(null)}>
            <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border-0" onClick={e => e.stopPropagation()}>
              <div className="bg-gradient-to-r from-pink-600 to-rose-600 px-6 py-5 text-white">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-semibold text-pink-100 uppercase tracking-wide bg-white/20 px-2.5 py-0.5 rounded-full">✈️ Outstation</span>
                    <h2 className="text-xl font-bold text-white mt-1 uppercase">{headerTitle}</h2>
                  </div>
                  <button onClick={() => setSelectedOutstation(null)} className="text-white/70 hover:text-white transition-colors">
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>
              <div className="px-6 py-5 space-y-4">
                <div className="flex items-start gap-3">
                  <MapPin className="w-4 h-4 text-pink-600 mt-1" />
                  <div>
                    <p className="text-xs text-foreground font-medium uppercase tracking-wide">Destination</p>
                    <p className="font-semibold text-foreground uppercase">{selectedOutstation.destination}</p>
                  </div>
                </div>
                {(selectedOutstation.project || selectedOutstation.purpose) && (
                  <div className="flex items-start gap-3">
                    <Plane className="w-4 h-4 text-pink-600 mt-1" />
                    <div>
                      <p className="text-xs text-foreground font-medium uppercase tracking-wide">Project / Purpose</p>
                      <p className="font-semibold text-foreground">{selectedOutstation.project ? selectedOutstation.project : selectedOutstation.purpose} {selectedOutstation.project && selectedOutstation.purpose ? `(${selectedOutstation.purpose})` : ''}</p>
                    </div>
                  </div>
                )}
                <div className="flex items-start gap-3">
                  <CalendarIcon className="w-4 h-4 text-pink-600 mt-1" />
                  <div>
                    <p className="text-xs text-foreground font-medium uppercase tracking-wide">Duration</p>
                    <p className="font-semibold text-foreground">{startStr} — {endStr} <span className="ml-2 text-xs font-bold text-pink-600 dark:text-pink-400">Total day: {totalDays} day{totalDays > 1 ? 's' : ''}</span></p>
                  </div>
                </div>
              </div>
              <div className="px-6 pb-5 flex justify-end">
                <Button onClick={() => setSelectedOutstation(null)} className="bg-pink-600 hover:bg-pink-700 text-white font-semibold">Close</Button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* Attendance Detail Modal */}
      {selectedAttendance && createPortal(
        <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300" onClick={() => setSelectedAttendance(null)}>
          <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden border-0" onClick={e => e.stopPropagation()}>
            <div className="bg-gradient-to-r from-[#5e0080] via-[#942392] to-purple-600 px-6 py-5 text-white">
              <div className="flex items-start justify-between">
                <div>
                  <span className="text-xs font-semibold text-purple-100 uppercase tracking-wide bg-white/20 px-2.5 py-0.5 rounded-full">🟢 Attendance Log</span>
                  <h2 className="text-xl font-bold text-white mt-1">Present</h2>
                </div>
                <button onClick={() => setSelectedAttendance(null)} className="text-white/70 hover:text-white transition-colors">
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                {/* Clock In Card */}
                <div className="flex items-stretch rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-900/20 overflow-hidden">
                  <div className="w-1.5 self-stretch bg-emerald-500 flex-shrink-0" />
                  <div className="px-4 py-3 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">Clock In</p>
                    <p className="text-xl font-semibold text-emerald-600 dark:text-emerald-400 mt-1 leading-tight">{formatTime12(selectedAttendance.clock_in)}</p>
                  </div>
                </div>
                {/* Clock Out Card */}
                <div className="flex items-stretch rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/20 overflow-hidden">
                  <div className="w-1.5 self-stretch bg-purple-500 flex-shrink-0" />
                  <div className="px-4 py-3 flex-1">
                    <p className="text-[10px] font-bold uppercase tracking-widest text-purple-600 dark:text-purple-400">Clock Out</p>
                    <p className="text-xl font-semibold text-purple-600 dark:text-purple-400 mt-1 leading-tight">{selectedAttendance.clock_out ? formatTime12(selectedAttendance.clock_out) : '—'}</p>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between pt-2">
                <div className="flex items-center gap-2">
                  <Clock className="w-4 h-4 text-purple-600" />
                  <span className="text-sm font-semibold text-foreground">Working Hours:</span>
                </div>
                <span className="text-sm font-semibold text-foreground bg-purple-100 dark:bg-purple-900/30 text-purple-700 dark:text-purple-300 px-3 py-1 rounded-full">
                  {getWorkingHours(selectedAttendance.clock_in, selectedAttendance.clock_out) || '-'}
                </span>
              </div>
            </div>
            <div className="px-6 pb-5 flex justify-end">
              <Button onClick={() => setSelectedAttendance(null)} className="bg-[#942392] hover:bg-[#5e0080] text-white font-semibold">Close</Button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Day Summary Modal */}
      {selectedDaySummary && (() => {
        const ds = selectedDaySummary;
        const isToday = isSameDay(ds.date, new Date());
        const hasContent = ds.holidays.length > 0 || ds.companyLeaves.length > 0 || ds.approvedLeaves.length > 0 || ds.outstations.length > 0 || ds.attendance.length > 0 || ds.notes.length > 0;
        return createPortal(
          <div
            className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm transition-all duration-300"
            onClick={() => setSelectedDaySummary(null)}
          >
            <div
              className="bg-card rounded-2xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden border-0 flex flex-col max-h-[85vh]"
              onClick={e => e.stopPropagation()}
            >
              {/* Header */}
              <div className="bg-gradient-to-r from-[#5e0080] via-[#942392] to-purple-600 px-6 py-5 text-white flex-shrink-0">
                <div className="flex items-start justify-between">
                  <div>
                    <span className="text-xs font-semibold text-purple-100 uppercase tracking-wide bg-white/20 px-2.5 py-0.5 rounded-full">
                      {isToday ? '📅 Today' : '📅 Daily Summary'}
                    </span>
                    <h2 className="text-2xl font-bold text-white mt-2">
                      {format(ds.date, 'EEEE')}
                    </h2>
                    <p className="text-purple-100 text-sm font-medium mt-0.5">
                      {format(ds.date, 'dd MMMM yyyy')}
                    </p>
                  </div>
                  <button
                    onClick={() => setSelectedDaySummary(null)}
                    className="text-white/70 hover:text-white transition-colors mt-1"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="overflow-y-auto flex-1 px-6 py-5 space-y-4">
                {!hasContent && (
                  <div className="flex flex-col items-center justify-center py-10 text-foreground gap-2">
                    <CalendarIcon className="w-10 h-10 opacity-30" />
                    <p className="text-sm font-semibold">No activity recorded for this day</p>
                  </div>
                )}

                {/* Holidays */}
                {ds.holidays.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">🏖️ Public Holiday</p>
                    <div className="flex flex-col gap-2">
                      {ds.holidays.map((h, i) => (
                        <div key={i} className="flex items-center rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 overflow-hidden">
                          <div className="w-1 self-stretch bg-red-500 flex-shrink-0" />
                          <p className="font-semibold text-red-700 dark:text-red-300 text-sm px-3 py-2.5">{h.name}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Company Leave */}
                {ds.companyLeaves.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">🟣 Company Leave</p>
                    <div className="flex flex-col gap-2">
                      {ds.companyLeaves.map((cl, i) => (
                        <div key={i} className="flex items-start rounded-xl bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 overflow-hidden">
                          <div className="w-1 self-stretch bg-purple-500 flex-shrink-0" />
                          <div className="px-3 py-2.5">
                            <p className="font-semibold text-purple-700 dark:text-purple-300 text-sm uppercase">{cl.leave_name}</p>
                            <p className="text-xs text-purple-500 dark:text-purple-400">{cl.leave_type} · {fmtDate(cl.start_date)} – {fmtDate(cl.end_date)}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Approved Leave */}
                {ds.approvedLeaves.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">✅ Approved Leave</p>
                    <div className="flex flex-col gap-2">
                      {ds.approvedLeaves.map((l, i) => {
                        const info = getLeaveTypeInfo(l.leave_type);
                        const totalDays = getTotalDays(l.start_date?.slice(0,10) || '', l.end_date?.slice(0,10) || '');
                        return (
                          <div key={i} className="flex items-start rounded-xl bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 overflow-hidden">
                            <div className="w-1 self-stretch bg-emerald-500 flex-shrink-0" />
                            <div className="flex-1 px-3 py-2.5">
                              <p className="font-semibold text-emerald-700 dark:text-emerald-300 text-sm">{info.fullTitle}</p>
                              {l.reason && <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">Reason: {l.reason}</p>}
                              <p className="text-xs text-emerald-500 mt-0.5">{fmtDate(l.start_date)} → {fmtDate(l.end_date)} · <span className="font-bold">{totalDays} day{totalDays > 1 ? 's' : ''}</span></p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Outstation */}
                {ds.outstations.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">✈️ Outstation</p>
                    <div className="flex flex-col gap-2">
                      {ds.outstations.map((o, i) => {
                        const totalDays = getTotalDays(o.start_date?.slice(0,10) || '', o.end_date?.slice(0,10) || '');
                        return (
                          <div key={i} className="flex items-start rounded-xl bg-pink-50 dark:bg-pink-900/20 border border-pink-200 dark:border-pink-800 overflow-hidden">
                            <div className="w-1 self-stretch bg-pink-500 flex-shrink-0" />
                            <div className="flex-1 px-3 py-2.5">
                              <p className="font-semibold text-pink-700 dark:text-pink-300 text-sm uppercase">{o.project || o.purpose || o.destination}</p>
                              <p className="text-xs text-pink-600 dark:text-pink-400 mt-0.5">📍 {o.destination}</p>
                              {(o.project || o.purpose) && (
                                <p className="text-xs text-pink-500 mt-0.5">{o.project ? `Project: ${o.project}` : ''}{o.project && o.purpose ? ' · ' : ''}{o.purpose ? `Purpose: ${o.purpose}` : ''}</p>
                              )}
                              <p className="text-xs text-pink-500 mt-0.5">{fmtDate(o.start_date)} — {fmtDate(o.end_date)} · <span className="font-bold">{totalDays} day{totalDays > 1 ? 's' : ''}</span></p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Attendance */}
                {ds.attendance.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">🟢 Attendance</p>
                    <div className="flex flex-col gap-2">
                      {ds.attendance.map((a, i) => {
                        const inStr = formatTime12(a.clock_in);
                        const outStr = a.clock_out ? formatTime12(a.clock_out) : null;
                        const workingHrs = getWorkingHours(a.clock_in, a.clock_out);
                        return (
                          <div key={i} className="flex items-stretch rounded-xl bg-[#942392]/5 dark:bg-purple-900/20 border border-[#942392]/20 dark:border-purple-800 overflow-hidden">
                            <div className="w-1 self-stretch bg-[#942392] flex-shrink-0" />
                            <div className="flex-1 px-3 py-2.5 space-y-2">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-[#942392] dark:text-purple-300 uppercase tracking-wide">🟢 Present</span>
                                {workingHrs && (
                                  <span className="text-xs font-bold bg-purple-100 dark:bg-purple-900/40 text-purple-700 dark:text-purple-300 px-2 py-0.5 rounded-full">⏱ {workingHrs}</span>
                                )}
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div className="flex items-center gap-2">
                                  
                                  <div>
                                    <p className="text-[10px] text-foreground uppercase font-semibold">Clock In</p>
                                    <p className="text-sm font-bold text-foreground">{inStr}</p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2">
                                  
                                  <div>
                                    <p className="text-[10px] text-foreground uppercase font-semibold">Clock Out</p>
                                    <p className="text-sm font-bold text-foreground">{outStr || '—'}</p>
                                  </div>
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Personal Notes / Events */}
                {ds.notes.length > 0 && (
                  <div>
                    <p className="text-[10px] font-bold uppercase tracking-widest text-black dark:text-white mb-2">📝 Personal Events</p>
                    <div className="flex flex-col gap-2">
                      {ds.notes.map((note, i) => {
                        const isReminder = note.type === 'reminder';
                        const isMeeting = note.type === 'meeting';
                        const customCat = customCategories.find(c => c.id === note.type);
                        const title = note.note_text.split('\n')[0];
                        let barColor = 'bg-blue-500';
                        let barStyle: React.CSSProperties | undefined = undefined;
                        let bgClass = 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800';
                        let bgStyle: React.CSSProperties | undefined = undefined;
                        let textClass = 'text-blue-700 dark:text-blue-300';
                        let textStyle: React.CSSProperties | undefined = undefined;
                        
                        if (isReminder) { barColor = 'bg-yellow-500'; bgClass = 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 dark:border-yellow-800'; textClass = 'text-yellow-700 dark:text-yellow-300'; }
                        if (isMeeting) { barColor = 'bg-green-500'; bgClass = 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800'; textClass = 'text-green-700 dark:text-green-300'; }
                        if (customCat) {
                          if (customCat.color.startsWith('#')) {
                            const hex = customCat.color;
                            barColor = '';
                            barStyle = { backgroundColor: hex };
                            bgClass = 'border';
                            bgStyle = { backgroundColor: `${hex}15`, borderColor: `${hex}40` };
                            textClass = '';
                            textStyle = { color: hex };
                          } else {
                            barColor = customCat.color;
                            bgClass = `${customCat.color}/10 border-${customCat.color.replace('bg-', '')}/30`;
                            textClass = `text-foreground`;
                          }
                        }
                        return (
                          <div key={i} className={`flex items-start rounded-xl border ${bgClass} overflow-hidden`} style={bgStyle}>
                            <div className={`w-1 self-stretch ${barColor} flex-shrink-0`} style={barStyle} />
                            <div className="px-3 py-2.5">
                              <p className={`font-semibold text-sm ${textClass}`} style={textStyle}>{title}</p>
                              <p className="text-xs text-foreground capitalize mt-0.5">{isReminder ? 'Reminder' : isMeeting ? 'Meeting' : customCat?.name || 'Note'}</p>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-6 py-4 border-t border-border flex-shrink-0 flex justify-end">
                <Button
                  onClick={() => setSelectedDaySummary(null)}
                  className="bg-gradient-to-r from-[#942392] to-purple-600 hover:from-[#5e0080] hover:to-purple-700 text-white font-semibold px-6"
                >
                  Close
                </Button>
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      <DeleteConfirmDialog
        open={!!pendingDeleteEvent}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteEvent(null);
            setDeleteCalendarError(null);
          }
        }}
        title="Delete Event?"
        description="Are you sure you want to permanently delete this calendar event?"
        itemLabel={pendingDeleteEvent?.title || ""}
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Delete Event"
        isDeleting={deletingCalendarItem}
        error={deleteCalendarError}
        onConfirm={async () => {
          if (!pendingDeleteEvent) return;
          const ok = await handleDeleteNote(pendingDeleteEvent.id);
          if (ok) {
            setPendingDeleteEvent(null);
            setSelectedEvent(null);
          }
        }}
      />

      <DeleteConfirmDialog
        open={!!pendingDeleteCompanyLeave}
        onOpenChange={(open) => {
          if (!open) {
            setPendingDeleteCompanyLeave(null);
            setDeleteCalendarError(null);
          }
        }}
        title="Delete Company Leave?"
        description="Are you sure you want to permanently delete this company leave?"
        itemLabel={pendingDeleteCompanyLeave?.title || ""}
        warningMessage="This action is permanent and cannot be undone."
        confirmButtonLabel="Delete Leave"
        isDeleting={deletingCalendarItem}
        error={deleteCalendarError}
        onConfirm={async () => {
          if (!pendingDeleteCompanyLeave) return;
          const ok = await handleDeleteCompanyLeave(pendingDeleteCompanyLeave.id);
          if (ok) {
            setPendingDeleteCompanyLeave(null);
            setSelectedCompanyLeave(null);
          }
        }}
      />

    </div>
  );
}



