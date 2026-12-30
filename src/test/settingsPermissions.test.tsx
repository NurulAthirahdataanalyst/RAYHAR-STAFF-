import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import AppSidebar from "@/components/layout/AppSidebar";
import { SettingsLayout } from "@/modules/multi-company/modules/SettingsHub/SettingsLayout";
import { PageHeaderProvider } from "@/components/layout/PageHeader";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("lucide-react", () => {
  const Icon = () => React.createElement("span");
  return {
    __esModule: true,
    LayoutDashboard: Icon, Clock: Icon, CalendarDays: Icon, ClipboardList: Icon,
    FilePlus2: Icon, FileSearch: Icon, FileCheck: Icon, FileText: Icon,
    CheckSquare: Icon, Users: Icon, Briefcase: Icon, Building2: Icon,
    BarChart3: Icon, LogOut: Icon, ChevronLeft: Icon, ChevronRight: Icon,
    ChevronDown: Icon, ChevronUp: Icon, X: Icon, Moon: Icon, Sun: Icon,
    PieChart: Icon, Settings: Icon, Calendar: Icon, Menu: Icon,
    PanelLeftClose: Icon, PanelLeftOpen: Icon, Plane: Icon, MapPinned: Icon,
    Database: Icon, History: Icon, ShieldCheck: Icon, ArrowRightLeft: Icon,
    Layers: Icon, MapPin: Icon, Boxes: Icon, CalendarClock: Icon,
    FileCheck2: Icon, ShieldAlert: Icon, ArrowLeft: Icon, Eye: Icon,
    Camera: Icon, Save: Icon, CheckCircle2: Icon, Loader2: Icon,
    Sparkles: Icon, SlidersHorizontal: Icon, Info: Icon, Check: Icon,
    Keyboard: Icon, RotateCcw: Icon, Timer: Icon,
  };
});

interface MockRoleState {
  role: string;
  permissions: string[];
  permissionLevels: Record<string, "view" | "edit">;
  loading: boolean;
}

let mockRoleState: MockRoleState = {
  role: "managing_director",
  permissions: [],
  permissionLevels: {},
  loading: false,
};

const mockHasPermission = (perm: string | string[]) => {
  if (mockRoleState.role === "hr_admin") return true;
  if (Array.isArray(perm)) return perm.some((p) => mockRoleState.permissions.includes(p));
  return mockRoleState.permissions.includes(perm);
};

const mockCanEdit = (permKey: string) => {
  if (mockRoleState.role === "hr_admin") return true;
  if (!mockRoleState.permissions.includes(permKey)) return false;
  return (mockRoleState.permissionLevels[permKey] || "edit") === "edit";
};

const mockCanView = (permKey: string) => {
  if (mockRoleState.role === "hr_admin") return true;
  return mockRoleState.permissions.includes(permKey);
};

vi.mock("@/contexts/RoleContext", () => ({
  useRole: () => ({
    role: mockRoleState.role,
    roleName: "Employee - testing",
    isSystemRole: false,
    scopeType: "Parent Group Data",
    permissions: mockRoleState.permissions,
    permissionLevels: mockRoleState.permissionLevels,
    loading: mockRoleState.loading,
    hasPermission: mockHasPermission,
    canEdit: mockCanEdit,
    canView: mockCanView,
  }),
}));

vi.mock("@/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: "u-1", email: "aina@rayhar.com", role: mockRoleState.role },
    signOut: vi.fn(),
  }),
}));

vi.mock("@/contexts/ThemeContext", () => ({
  useTheme: () => ({
    theme: "light",
    toggleTheme: vi.fn(),
  }),
}));

const mockActiveCompany = { id: 1, company_name: "Rayhar Travels", company_type: "main" };
const mockCompanies = [mockActiveCompany];
const mockIsModuleEnabled = () => true;
const mockIsPermissionEnabled = () => true;

vi.mock("@/modules/multi-company/contexts/CompanyContext", () => ({
  useCompany: () => ({
    activeCompany: mockActiveCompany,
    companies: mockCompanies,
    isModuleEnabled: mockIsModuleEnabled,
    isPermissionEnabled: mockIsPermissionEnabled,
    isParentGroupAdmin: false,
  }),
}));

vi.mock("@/modules/multi-company/components/DynamicSidebarLogo", () => ({
  DynamicSidebarLogo: () => <span>Rayhar Logo</span>,
}));

vi.mock("@/modules/multi-company/modules/SettingsHub/tabs/Tab1_SystemConfig", () => ({
  Tab1_SystemConfig: () => <div>System Activity Tab</div>,
}));

vi.mock("@/modules/multi-company/modules/SettingsHub/tabs/Tab6_WorkScheduleMgmt", () => ({
  Tab6_WorkScheduleMgmt: ({ readOnly }: { readOnly?: boolean }) => (
    <div data-testid="schedule-tab" data-readonly={String(Boolean(readOnly))}>
      Work Schedules Tab
    </div>
  ),
}));

vi.mock("@/modules/multi-company/modules/SettingsHub/tabs/Tab8_LeaveWorkflowConfig", () => ({
  Tab8_LeaveWorkflowConfig: ({ readOnly }: { readOnly?: boolean }) => (
    <div data-testid="leave-tab" data-readonly={String(Boolean(readOnly))}>
      Leave Workflow Tab
    </div>
  ),
}));

vi.mock("@/modules/multi-company/services/multiCompanyApi", () => ({
  multiCompanyApi: {
    getAttendanceSettings: vi.fn().mockResolvedValue({ late_threshold_minutes: 30 }),
    getCompanyWorkSchedules: vi.fn().mockResolvedValue([]),
    getAuditLogs: vi.fn().mockResolvedValue([]),
  },
}));

let container: HTMLDivElement | null = null;
let root: ReturnType<typeof createRoot> | null = null;

function mount(ui: React.ReactElement) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(ui);
  });
  return container;
}

beforeEach(() => {
  mockRoleState = {
    role: "managing_director",
    permissions: ["dashboard.view", "attendance.my", "gps.live_tracker"],
    permissionLevels: {},
    loading: false,
  };
});

afterEach(() => {
  if (root) {
    act(() => {
      root!.unmount();
    });
    root = null;
  }
  if (container) {
    container.remove();
    container = null;
  }
});

describe("Settings RBAC permissions & sidebar enforcement", () => {
  it("hides Settings and unchecked items in AppSidebar for a Parent Group Data custom role without settings.manage", () => {
    const host = mount(
      <MemoryRouter initialEntries={["/"]}>
        <AppSidebar mobileOpen={false} onMobileClose={() => {}} />
      </MemoryRouter>
    );

    const text = host.textContent || "";
    expect(text).toContain("Dashboard");
    expect(text).toContain("GPS Live Tracker");
    expect(text).not.toContain("Settings");
    expect(text).not.toContain("COMPANY SETUP");
    expect(text).not.toContain("People & Workforce");
  });

  it("shows 403 | Forbidden popup and blocks Settings content when user lacks settings.manage", () => {
    const host = mount(
      <MemoryRouter initialEntries={["/settings"]}>
        <PageHeaderProvider>
          <Routes>
            <Route path="/" element={<div>Dashboard Home</div>} />
            <Route path="/settings" element={<SettingsLayout />} />
          </Routes>
        </PageHeaderProvider>
      </MemoryRouter>
    );

    const text = host.textContent || "";
    expect(text).toContain("403 | Forbidden");
    expect(text).toContain("You are not authorized to view this page.");
    expect(text).toContain("Return to Dashboard");
    expect(text).not.toContain("Configuration Tabs");
    expect(text).not.toContain("Deploy Attendance Configurations");

    const returnBtn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Return to Dashboard")
    );
    expect(returnBtn).toBeTruthy();
    act(() => {
      returnBtn!.click();
    });
    expect(host.textContent).toContain("Dashboard Home");
  });

  it("shows Settings in sidebar and enforces View-Only mode when settings.manage is set to view", async () => {
    mockRoleState = {
      role: "managing_director",
      permissions: ["dashboard.view", "settings.manage"],
      permissionLevels: { "settings.manage": "view" },
      loading: false,
    };

    const sidebarHost = mount(
      <MemoryRouter initialEntries={["/settings"]}>
        <AppSidebar mobileOpen={false} onMobileClose={() => {}} />
      </MemoryRouter>
    );
    expect(sidebarHost.textContent).toContain("Settings");

    act(() => {
      root!.unmount();
    });
    sidebarHost.remove();
    root = null;
    container = null;

    const settingsHost = mount(
      <MemoryRouter initialEntries={["/settings"]}>
        <PageHeaderProvider>
          <SettingsLayout />
        </PageHeaderProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    const text = settingsHost.textContent || "";
    expect(text).toContain("View-Only Access");
    expect(text).toContain("Configuration Tabs");
    expect(text).not.toContain("Deploy Attendance Configurations");
    const fieldset = settingsHost.querySelector("fieldset");
    expect(fieldset?.disabled).toBe(true);
  });

  it("enables full Settings editing when settings.manage is set to edit", async () => {
    mockRoleState = {
      role: "managing_director",
      permissions: ["dashboard.view", "settings.manage"],
      permissionLevels: { "settings.manage": "edit" },
      loading: false,
    };

    const settingsHost = mount(
      <MemoryRouter initialEntries={["/settings"]}>
        <PageHeaderProvider>
          <SettingsLayout />
        </PageHeaderProvider>
      </MemoryRouter>
    );

    await act(async () => {
      await Promise.resolve();
    });

    const text = settingsHost.textContent || "";
    expect(text).not.toContain("View-Only Access");
    expect(text).toContain("Deploy Attendance Configurations");
    const fieldset = settingsHost.querySelector("fieldset");
    expect(fieldset?.disabled).toBe(false);
  });
});
