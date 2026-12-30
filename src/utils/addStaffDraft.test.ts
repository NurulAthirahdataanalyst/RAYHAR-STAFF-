import { beforeEach, describe, expect, it } from "vitest";
import {
  AddStaffDraft,
  clearAddStaffDraft,
  getAddStaffDraftKey,
  hasMeaningfulAddStaffDraft,
  loadAddStaffDraft,
  saveAddStaffDraft,
} from "./addStaffDraft";

function makeDraft(overrides: Partial<AddStaffDraft> = {}): AddStaffDraft {
  return {
    companyId: 1,
    name: "",
    ic: "",
    phone: "",
    joinDate: "",
    branch: "HQ",
    department: "Customer Service",
    role: "Employee",
    email: "",
    isLeaveManual: false,
    annualLeave: "14",
    medicalLeave: "14",
    replacementLeave: "0",
    unpaidLeave: "30",
    updatedAt: "2026-12-30T03:00:00.000Z",
    ...overrides,
  };
}

describe("addStaffDraft sessionStorage helper", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("does not treat an untouched default form as a meaningful draft", () => {
    const emptyDraft = makeDraft();
    expect(hasMeaningfulAddStaffDraft(emptyDraft)).toBe(false);

    saveAddStaffDraft(emptyDraft);
    expect(loadAddStaffDraft(1)).toBeNull();
    expect(window.sessionStorage.getItem(getAddStaffDraftKey(1))).toBeNull();
  });

  it("saves and restores a meaningful draft scoped by companyId", () => {
    const company1Draft = makeDraft({
      companyId: 1,
      name: "AHMAD ALBAB",
      ic: "900101-14-5678",
      phone: "012-3456789",
      joinDate: "2026-01-15",
      branch: "KUL",
      department: "",
      role: "Branch Leader",
      email: "ahmad@rayhar.com",
    });

    saveAddStaffDraft(company1Draft);

    const restoredCompany1 = loadAddStaffDraft(1);
    expect(restoredCompany1).not.toBeNull();
    expect(restoredCompany1?.name).toBe("AHMAD ALBAB");
    expect(restoredCompany1?.branch).toBe("KUL");
    expect(restoredCompany1?.role).toBe("Branch Leader");
    expect(restoredCompany1?.email).toBe("ahmad@rayhar.com");

    // Must not leak into Company 2
    expect(loadAddStaffDraft(2)).toBeNull();
  });

  it("treats manual leave overrides as a meaningful draft", () => {
    const manualLeaveDraft = makeDraft({
      companyId: 3,
      isLeaveManual: true,
      annualLeave: "18",
      medicalLeave: "16",
      replacementLeave: "2",
      unpaidLeave: "30",
    });

    saveAddStaffDraft(manualLeaveDraft);

    const restored = loadAddStaffDraft(3);
    expect(restored).not.toBeNull();
    expect(restored?.isLeaveManual).toBe(true);
    expect(restored?.annualLeave).toBe("18");
    expect(restored?.replacementLeave).toBe("2");
  });

  it("clears only the targeted company draft", () => {
    saveAddStaffDraft(makeDraft({ companyId: 1, name: "STAFF ONE" }));
    saveAddStaffDraft(makeDraft({ companyId: 2, name: "STAFF TWO" }));

    clearAddStaffDraft(1);

    expect(loadAddStaffDraft(1)).toBeNull();
    expect(loadAddStaffDraft(2)?.name).toBe("STAFF TWO");
  });

  it("removes draft when all user-entered fields are cleared back to empty", () => {
    saveAddStaffDraft(makeDraft({ companyId: 1, name: "TEMP USER" }));
    expect(loadAddStaffDraft(1)).not.toBeNull();

    saveAddStaffDraft(makeDraft({ companyId: 1, name: "   " }));
    expect(loadAddStaffDraft(1)).toBeNull();
  });

  it("fails safely and returns null for corrupted sessionStorage JSON", () => {
    window.sessionStorage.setItem(getAddStaffDraftKey(1), "{not-valid-json");
    expect(loadAddStaffDraft(1)).toBeNull();
  });

  it("never serializes any password property into sessionStorage", () => {
    const draftWithExtra = {
      ...makeDraft({ companyId: 1, name: "SITI NURHALIZA", email: "siti@rayhar.com" }),
      password: "SuperSecretPassword123!",
    } as AddStaffDraft;

    saveAddStaffDraft(draftWithExtra);

    const raw = window.sessionStorage.getItem(getAddStaffDraftKey(1)) || "";
    expect(raw).not.toContain("SuperSecretPassword123!");
    expect(raw).not.toContain('"password"');
  });
});
