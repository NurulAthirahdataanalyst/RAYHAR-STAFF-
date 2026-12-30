import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { PermissionRoute } from "@/components/auth/PermissionRoute";

(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("lucide-react", () => {
  const Icon = () => React.createElement("span");
  return {
    __esModule: true,
    ShieldAlert: Icon,
    ArrowLeft: Icon,
  };
});

let mockRoleState = {
  role: "managing_director",
  permissions: [] as string[],
  loading: false,
};

let mockCompanyState = {
  enabledModules: new Set<string>(["organization_entities", "settings", "analytics"]),
  disabledPermissions: new Set<string>(),
  isParentGroupAdmin: false,
};

const mockHasPermission = (perm: string | string[]) => {
  if (mockRoleState.role === "hr_admin") return true;
  if (Array.isArray(perm)) return perm.some((p) => mockRoleState.permissions.includes(p));
  return mockRoleState.permissions.includes(perm);
};

const mockIsModuleEnabled = (key: string) => mockCompanyState.enabledModules.has(key);
const mockIsPermissionEnabled = (key: string) => !mockCompanyState.disabledPermissions.has(key);

vi.mock("@/contexts/RoleContext", () => ({
  useRole: () => ({
    role: mockRoleState.role,
    hasPermission: mockHasPermission,
    loading: mockRoleState.loading,
  }),
}));

vi.mock("@/modules/multi-company/contexts/CompanyContext", () => ({
  useCompany: () => ({
    isModuleEnabled: mockIsModuleEnabled,
    isPermissionEnabled: mockIsPermissionEnabled,
    isParentGroupAdmin: mockCompanyState.isParentGroupAdmin,
  }),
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
    permissions: ["dashboard.view"],
    loading: false,
  };
  mockCompanyState = {
    enabledModules: new Set(["organization_entities", "settings", "analytics", "outstation"]),
    disabledPermissions: new Set(),
    isParentGroupAdmin: false,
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

describe("PermissionRoute app-wide 403 Forbidden guard", () => {
  it("blocks /organization/branches with 403 | Forbidden when role lacks branch permission and navigates back to Dashboard", () => {
    const host = mount(
      <MemoryRouter initialEntries={["/organization/branches"]}>
        <Routes>
          <Route path="/" element={<div>Dashboard Home</div>} />
          <Route
            path="/organization/branches"
            element={
              <PermissionRoute
                permission={["organization.branches", "employee.branch"]}
                moduleKey="organization_entities"
              >
                <div>Branches & Geofence Page</div>
              </PermissionRoute>
            }
          />
        </Routes>
      </MemoryRouter>
    );

    expect(host.textContent).toContain("403 | Forbidden");
    expect(host.textContent).toContain("You are not authorized to view this page.");
    expect(host.textContent).not.toContain("Branches & Geofence Page");

    const btn = Array.from(host.querySelectorAll("button")).find((b) =>
      b.textContent?.includes("Return to Dashboard")
    );
    expect(btn).toBeTruthy();
    act(() => {
      btn!.click();
    });
    expect(host.textContent).toContain("Dashboard Home");
  });

  it("allows /organization/branches when role has employee.branch or organization.branches", () => {
    mockRoleState.permissions = ["employee.branch"];

    const host = mount(
      <MemoryRouter initialEntries={["/organization/branches"]}>
        <PermissionRoute
          permission={["organization.branches", "employee.branch"]}
          moduleKey="organization_entities"
        >
          <div>Branches & Geofence Page</div>
        </PermissionRoute>
      </MemoryRouter>
    );

    expect(host.textContent).toContain("Branches & Geofence Page");
    expect(host.textContent).not.toContain("403 | Forbidden");
  });

  it("blocks route when company module is disabled even if role has permission", () => {
    mockRoleState.role = "hr_admin";
    mockCompanyState.enabledModules = new Set(["settings"]);

    const host = mount(
      <MemoryRouter initialEntries={["/outstation"]}>
        <PermissionRoute permission="outstation.dashboard" moduleKey="outstation">
          <div>Outstation Dashboard</div>
        </PermissionRoute>
      </MemoryRouter>
    );

    expect(host.textContent).toContain("403 | Forbidden");
    expect(host.textContent).not.toContain("Outstation Dashboard");
  });

  it("blocks Group & Entities routes when user is not a Parent Group Admin", () => {
    mockRoleState.permissions = ["organization.entities"];
    mockCompanyState.isParentGroupAdmin = false;

    const host = mount(
      <MemoryRouter initialEntries={["/organization/entities"]}>
        <PermissionRoute
          permission="organization.entities"
          moduleKey="organization_entities"
          requireParentGroupAdmin
        >
          <div>Company Entities Page</div>
        </PermissionRoute>
      </MemoryRouter>
    );

    expect(host.textContent).toContain("403 | Forbidden");
    expect(host.textContent).not.toContain("Company Entities Page");
  });

  it("allows standard Employee self-service routes when allowStandardEmployee is set", () => {
    mockRoleState.role = "employee";
    mockRoleState.permissions = ["dashboard.view"];

    const host = mount(
      <MemoryRouter initialEntries={["/analytics"]}>
        <PermissionRoute permission="analytics.employee" moduleKey="analytics" allowStandardEmployee>
          <div>My Analytics Page</div>
        </PermissionRoute>
      </MemoryRouter>
    );

    expect(host.textContent).toContain("My Analytics Page");
    expect(host.textContent).not.toContain("403 | Forbidden");
  });
});
