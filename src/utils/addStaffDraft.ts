export interface AddStaffDraft {
  companyId: number;
  name: string;
  ic: string;
  phone: string;
  joinDate: string;
  branch: string;
  department: string;
  role: string;
  email: string;
  isLeaveManual: boolean;
  annualLeave: string;
  medicalLeave: string;
  replacementLeave: string;
  unpaidLeave: string;
  updatedAt: string;
}

const DRAFT_KEY_PREFIX = "rayhar_add_staff_draft_v1_";

export function getAddStaffDraftKey(companyId: number): string {
  return `${DRAFT_KEY_PREFIX}${Number(companyId) || 1}`;
}

export function hasMeaningfulAddStaffDraft(
  draft: Partial<AddStaffDraft> | null | undefined
): boolean {
  if (!draft) return false;
  return Boolean(
    draft.name?.trim() ||
      draft.ic?.trim() ||
      draft.phone?.trim() ||
      draft.joinDate?.trim() ||
      draft.email?.trim() ||
      draft.isLeaveManual
  );
}

export function loadAddStaffDraft(companyId: number): AddStaffDraft | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(getAddStaffDraftKey(companyId));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AddStaffDraft>;
    if (!parsed || typeof parsed !== "object") return null;
    if (Number(parsed.companyId) !== (Number(companyId) || 1)) return null;

    const normalized: AddStaffDraft = {
      companyId: Number(companyId) || 1,
      name: typeof parsed.name === "string" ? parsed.name : "",
      ic: typeof parsed.ic === "string" ? parsed.ic : "",
      phone: typeof parsed.phone === "string" ? parsed.phone : "",
      joinDate: typeof parsed.joinDate === "string" ? parsed.joinDate : "",
      branch: typeof parsed.branch === "string" ? parsed.branch : "",
      department: typeof parsed.department === "string" ? parsed.department : "",
      role: typeof parsed.role === "string" ? parsed.role : "",
      email: typeof parsed.email === "string" ? parsed.email : "",
      isLeaveManual: Boolean(parsed.isLeaveManual),
      annualLeave: typeof parsed.annualLeave === "string" ? parsed.annualLeave : "",
      medicalLeave: typeof parsed.medicalLeave === "string" ? parsed.medicalLeave : "",
      replacementLeave: typeof parsed.replacementLeave === "string" ? parsed.replacementLeave : "",
      unpaidLeave: typeof parsed.unpaidLeave === "string" ? parsed.unpaidLeave : "",
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };

    return hasMeaningfulAddStaffDraft(normalized) ? normalized : null;
  } catch {
    return null;
  }
}

export function saveAddStaffDraft(draft: AddStaffDraft): void {
  if (typeof window === "undefined") return;
  try {
    const key = getAddStaffDraftKey(draft.companyId);
    if (!hasMeaningfulAddStaffDraft(draft)) {
      window.sessionStorage.removeItem(key);
      return;
    }

    // Explicitly serialize only non-sensitive fields (never store passwords).
    const payload: AddStaffDraft = {
      companyId: Number(draft.companyId) || 1,
      name: draft.name,
      ic: draft.ic,
      phone: draft.phone,
      joinDate: draft.joinDate,
      branch: draft.branch,
      department: draft.department,
      role: draft.role,
      email: draft.email,
      isLeaveManual: Boolean(draft.isLeaveManual),
      annualLeave: draft.annualLeave,
      medicalLeave: draft.medicalLeave,
      replacementLeave: draft.replacementLeave,
      unpaidLeave: draft.unpaidLeave,
      updatedAt: draft.updatedAt || new Date().toISOString(),
    };

    window.sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private-mode restrictions
  }
}

export function clearAddStaffDraft(companyId: number): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(getAddStaffDraftKey(companyId));
  } catch {
    // Ignore storage errors
  }
}
