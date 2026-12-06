import { resolveEffectiveLeaveStatus } from "@/utils/leaveFormat";

export type LeaveType = 
  | "Annual/Emergency Leave" 
  | "Replacement Leave" 
  | "Unpaid Leave" 
  | "Sick Leave"
  | "Cuti Tahunan" 
  | "Cuti Ganti" 
  | "Cuti Tanpa Gaji" 
  | "Cuti Sakit";

export type ReplacementValidation = {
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
};

export type LeaveRequest = {
  id: string;
  userId?: string;
  type: LeaveType;
  from: string;
  to: string;
  days: number;
  leaveSession?: string;
  startSession?: string;
  endSession?: string;
  status: "Pending Branch Leader" | "Pending HOD" | "Pending Operation Manager" | "Pending Finance" | "Pending MD" | "Approved" | "Rejected" | string;
  reason: string;
  appliedAt: string;
  formFileName: string;
  approverRole?: string;
  attachmentName?: string;
  phone?: string;
  waris_nama?: string;
  waris_phone?: string;
  waris_alamat?: string;
  waris_hubungan?: string;
  replacement_validations?: ReplacementValidation[];
};

export const LEAVE_STORAGE_KEY = "rayhar_leave_requests";

export const leaveTypeLabels: Record<LeaveType, string> = {
  "Annual/Emergency Leave": "ANNUAL/EMERGENCY LEAVE",
  "Replacement Leave": "REPLACEMENT LEAVE",
  "Unpaid Leave": "UNPAID LEAVE",
  "Sick Leave": "SICK LEAVE",
  "Cuti Tahunan": "ANNUAL/EMERGENCY LEAVE",
  "Cuti Ganti": "REPLACEMENT LEAVE",
  "Cuti Tanpa Gaji": "UNPAID LEAVE",
  "Cuti Sakit": "SICK LEAVE",
};

export const getLeaveRequests = (): LeaveRequest[] => {
  if (typeof window === "undefined") return [];

  try {
    const storedRequests = window.localStorage.getItem(LEAVE_STORAGE_KEY);
    const parsed = storedRequests ? (JSON.parse(storedRequests) as LeaveRequest[]) : [];
    return parsed.map((req) => ({
      ...req,
      status: resolveEffectiveLeaveStatus(req.status, req.from, req.status),
    }));
  } catch (error) {
    console.error("Unable to read leave requests:", error);
    return [];
  }
};

export const saveLeaveRequest = (request: LeaveRequest) => {
  const requests = getLeaveRequests();
  window.localStorage.setItem(LEAVE_STORAGE_KEY, JSON.stringify([request, ...requests]));
};

export const getUsedLeaveDays = (
  requests: LeaveRequest[],
  type: LeaveType,
  userId?: string
) => {
  return requests
    .filter((request) => {
      let isSameType = request.type === type;

      // Annual & Emergency Leave quota relates strictly to Annual & Emergency leaves only
      if (type === "Annual/Emergency Leave" || type === "Cuti Tahunan") {
        const reqType = (request.type as string) || "";
        isSameType = 
          reqType === "Annual/Emergency Leave" ||
          reqType === "Cuti Tahunan" ||
          reqType === "Annual Leave" ||
          reqType === "Emergency Leave" ||
          reqType.toUpperCase() === "ANNUAL/EMERGENCY LEAVE" ||
          reqType.toUpperCase() === "ANNUAL & EMERGENCY LEAVE";
      } else if (type === "Sick Leave" || type === "Cuti Sakit") {
        isSameType = request.type === "Sick Leave" || request.type === "Cuti Sakit";
      } else if (type === "Replacement Leave" || type === "Cuti Ganti") {
        isSameType = request.type === "Replacement Leave" || request.type === "Cuti Ganti";
      } else if (type === "Unpaid Leave" || type === "Cuti Tanpa Gaji") {
        isSameType = request.type === "Unpaid Leave" || request.type === "Cuti Tanpa Gaji";
      }

      // Check for replacement leave validation status overrides
      

      const isApproved = request.status === "Approved";
      const isSameEmployee = userId
        ? request.userId === userId
        : true;

      return isSameType && isApproved && isSameEmployee;
    })
    .reduce((total, request) => Math.round((total + Number(request.days || 0)) * 10) / 10, 0);
};

export const getLeaveFormFileName = (appliedAt: string, type: LeaveType, employeeName?: string) => {
  const submitDate = appliedAt.slice(0, 10);
  const leaveTypeName = type.toLowerCase().replace(/\s+/g, "-");
  
  if (employeeName) {
    const safeName = employeeName.toUpperCase().replace(/[^A-Z0-9]/g, "_");
    return `${safeName}-${submitDate}-${leaveTypeName}-form.pdf`;
  }

  return `${submitDate}-${leaveTypeName}-form.pdf`;
};

// Types and helper functions for dynamic multiple Cuti Ganti rows
export type CutiGantiRow = {
  tarikhCuti: string;
  tarikhGanti: string;
  keterangan: string;
  jamGanti: string | number;
};

export const parseCutiGantiRows = (
  reason: string,
  fallbackTarikh?: string,
  fallbackHari?: string,
  fallbackJam?: number
): CutiGantiRow[] => {
  if (!reason) {
    if (fallbackTarikh) {
      return [{
        tarikhCuti: fallbackTarikh,
        tarikhGanti: fallbackHari || "",
        keterangan: "Migrated",
        jamGanti: fallbackJam || 0
      }];
    }
    return [];
  }

  const match = reason.match(/\[CUTI_GANTI_DATA:([\s\S]*?)\]\]/);
  if (match) {
    try {
      const rawJson = reason.substring(reason.indexOf('[CUTI_GANTI_DATA:') + 17, reason.lastIndexOf(']]') + 1);
      return JSON.parse(rawJson) as CutiGantiRow[];
    } catch (e) {
      console.error("Failed to parse cuti ganti rows:", e);
    }
  }

  if (fallbackTarikh) {
    return [{
      tarikhCuti: fallbackTarikh,
      tarikhGanti: fallbackHari || "",
      keterangan: getCleanReason(reason) || "-",
      jamGanti: fallbackJam || 0
    }];
  }

  return [];
};

export const getCleanReason = (reason: string): string => {
  if (!reason) return "";
  return reason.split('[CUTI_GANTI_DATA:')[0].trim();
};

