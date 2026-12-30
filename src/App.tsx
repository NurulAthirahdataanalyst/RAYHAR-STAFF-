import { useEffect } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Analytics } from "@vercel/analytics/react";
import { AuthProvider, useAuth } from "@/contexts/AuthContext";
import { RoleProvider } from "@/contexts/RoleContext";
import { ThemeProvider } from "@/contexts/ThemeContext";
import { NotificationProvider } from "@/contexts/NotificationContext";
import AppLayout from "@/components/layout/AppLayout";
import { PermissionRoute } from "@/components/auth/PermissionRoute";
import { CompanyProvider } from "@/modules/multi-company/contexts/CompanyContext";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { supabase } from "@/integrations/supabase/client";
import { useUserActivityTracker } from "@/hooks/useUserActivityTracker";

import Dashboard from "./pages/Dashboard";
import Attendance from "./pages/Attendance";
import LeaveOverview from "./pages/LeaveOverview";
import LeaveManagement from "./pages/LeaveManagement";
import LeaveAdmin from "./pages/LeaveAdmin";
import LeaveCalendar from "./pages/LeaveCalendar";
import LeaveAnalytics from "./pages/LeaveAnalytics";
import EmployeeAnalytics from "./pages/EmployeeAnalytics";
import LeaveFormView from "./pages/LeaveFormView";
import Employees from "./pages/Employees";
import TemporaryAssignments from "./pages/TemporaryAssignments";
import Reports from "./pages/Reports";
import Profile from "./pages/Profile";
import SettingsPage from "./pages/Settings";
import Login from "./pages/Login";
import ResetPassword from "./pages/ResetPassword";
import NotFound from "./pages/NotFound";
import CalendarPage from "./pages/Calendar";
import MasterPlaceholder from "./pages/master/Placeholder";
import DepartmentDetails from "./pages/master/DepartmentDetails";
import LeaveEntitlementManagement from "./pages/master/LeaveEntitlementManagement";
import AttendanceDashboard from "./pages/hr-analytics/AttendanceDashboard";
import TeamAttendance from "./pages/TeamAttendance";
import TeamLeaveRequests from "./pages/TeamLeaveRequests";
import WorkforceInsights from "./pages/hr-analytics/WorkforceInsights";
import WorkforceCalendar from "./pages/hr-analytics/WorkforceCalendar";
import AttendanceReports from "./pages/reports/AttendanceReports";
import LeaveReports from "./pages/reports/LeaveReports";
import DepartmentReports from "./pages/reports/DepartmentReports";
import CompanyLeaveCalendar from "./pages/CompanyLeaveCalendar";
import OutstationDashboard from "./pages/outstation/OutstationDashboard";
import OutstationAssignment from "./pages/outstation/OutstationAssignment";
import MyOutstation from "./pages/outstation/MyOutstation";
import OutstationCalendar from "./pages/outstation/OutstationCalendar";
import OutstationAnalytics from "./pages/outstation/OutstationAnalytics";
import OutstationReports from "./pages/outstation/OutstationReports";
import GPSLocationTracker from "./pages/GPSLocationTracker";
import LocationHistory from "./pages/LocationHistory";
import Notifications from "./pages/Notifications";
// This code exists only to simulate browser tracking prevention behavior.
import TrackingTest from "./pages/TrackingTest";
import OrganizationEntities from "./pages/organization/OrganizationEntities";


const queryClient = new QueryClient();

function ProtectedRoutes() {
  const { user, loading } = useAuth();
  useUserActivityTracker();

  // If arriving from Supabase reset-password email (via Site URL fallback to /),
  // redirect immediately to /reset-password preserving hash/search instead of kicking to /login
  const hash = window.location.hash || "";
  const search = window.location.search || "";
  if (
    hash.includes("type=recovery") ||
    hash.includes("access_token=") ||
    search.includes("type=recovery")
  ) {
    return <Navigate to={`/reset-password${search}${hash}`} replace />;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace />;

  return (
    <RoleProvider>
      <CompanyProvider>
        <NotificationProvider>
        <ErrorBoundary>
          <AppLayout>
          <Routes>
          <Route path="/" element={<Dashboard />} />
          <Route
            path="/attendance"
            element={
              <PermissionRoute permission="attendance.my" moduleKey="attendance" allowStandardEmployee>
                <Attendance />
              </PermissionRoute>
            }
          />
          <Route
            path="/calendar/company-leave"
            element={
              <PermissionRoute permission="calendar.company_leave" moduleKey="calendar" allowStandardEmployee>
                <CompanyLeaveCalendar />
              </PermissionRoute>
            }
          />

          {/* LEAVE SYSTEM FLOW */}
          <Route
            path="/leave"
            element={
              <PermissionRoute permission={["leave.apply", "leave.my_requests"]} moduleKey="leave_management" allowStandardEmployee>
                <LeaveOverview />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/apply"
            element={
              <PermissionRoute permission="leave.apply" moduleKey="leave_management" allowStandardEmployee>
                <LeaveManagement />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/admin"
            element={
              <PermissionRoute permission="leave.approval" moduleKey="leave_admin">
                <LeaveAdmin />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/calendar"
            element={
              <PermissionRoute permission="leave.calendar" moduleKey="leave_admin">
                <LeaveCalendar />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/entitlement"
            element={
              <PermissionRoute permission="leave.entitlement" moduleKey="leave_admin">
                <LeaveEntitlementManagement />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/forms"
            element={
              <PermissionRoute permission="leave.my_requests" moduleKey="leave_management" allowStandardEmployee>
                <LeaveFormView />
              </PermissionRoute>
            }
          />

          <Route
            path="/employees"
            element={
              <PermissionRoute permission="employee.directory" moduleKey="employee_management">
                <Employees />
              </PermissionRoute>
            }
          />
          <Route path="/branches" element={<Navigate to="/organization/branches" replace />} />
          <Route
            path="/branches/temporary-assignments"
            element={
              <PermissionRoute permission="employee.temporary_assignment" moduleKey="employee_management">
                <TemporaryAssignments />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports"
            element={
              <PermissionRoute
                permission={["report.attendance", "report.leave", "report.outstation", "report.department"]}
                moduleKey="reports"
                allowStandardEmployee
              >
                <Reports />
              </PermissionRoute>
            }
          />
          <Route
            path="/gps-location-tracker"
            element={
              <PermissionRoute permission={["gps.live_tracker", "gps.tracker"]} moduleKey="gps">
                <GPSLocationTracker />
              </PermissionRoute>
            }
          />
          <Route
            path="/gps-location-tracker/history"
            element={
              <PermissionRoute permission={["gps.location_history", "gps.tracker"]} moduleKey="gps" allowStandardEmployee>
                <LocationHistory />
              </PermissionRoute>
            }
          />

          <Route
            path="/settings"
            element={
              <PermissionRoute permission="settings.manage" moduleKey="settings">
                <SettingsPage />
              </PermissionRoute>
            }
          />
          <Route path="/organization" element={<OrganizationEntities />} />
          <Route
            path="/organization/entities"
            element={
              <PermissionRoute permission="organization.entities" moduleKey="organization_entities" requireParentGroupAdmin>
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route path="/organization/personnel" element={<Navigate to="/employees" replace />} />
          <Route
            path="/organization/roles"
            element={
              <PermissionRoute permission={["organization.roles", "employee.role"]} moduleKey="organization_entities">
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route
            path="/organization/modules"
            element={
              <PermissionRoute permission="organization.modules" moduleKey="organization_entities" requireParentGroupAdmin>
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route
            path="/organization/transfer"
            element={
              <PermissionRoute permission="organization.transfer" moduleKey="organization_entities" requireParentGroupAdmin>
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route
            path="/organization/history"
            element={
              <PermissionRoute permission="organization.transfer" moduleKey="organization_entities" requireParentGroupAdmin>
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route
            path="/organization/branches"
            element={
              <PermissionRoute permission={["organization.branches", "employee.branch"]} moduleKey="organization_entities">
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route
            path="/organization/departments"
            element={
              <PermissionRoute permission={["organization.departments", "employee.department"]} moduleKey="organization_entities">
                <OrganizationEntities />
              </PermissionRoute>
            }
          />
          <Route path="/notifications" element={<Notifications />} />
          <Route
            path="/analytics"
            element={
              <PermissionRoute permission="analytics.employee" moduleKey="analytics" allowStandardEmployee>
                <EmployeeAnalytics />
              </PermissionRoute>
            }
          />
          <Route path="/hr-analytics" element={<Navigate to="/hr-analytics/attendance" replace />} />
          <Route
            path="/hr-analytics/attendance"
            element={
              <PermissionRoute permission="analytics.attendance" moduleKey="analytics">
                <AttendanceDashboard />
              </PermissionRoute>
            }
          />
          <Route
            path="/hr-analytics/leave"
            element={
              <PermissionRoute permission="analytics.leave" moduleKey="analytics">
                <LeaveAnalytics />
              </PermissionRoute>
            }
          />
          <Route path="/profile" element={<Profile />} />
          <Route
            path="/calendar"
            element={
              <PermissionRoute permission="calendar.work" moduleKey="calendar" allowStandardEmployee>
                <CalendarPage />
              </PermissionRoute>
            }
          />

          {/* Team-specific routes for Branch Leader / HOD */}
          <Route
            path="/team-attendance"
            element={
              <PermissionRoute permission="attendance.team" moduleKey="attendance">
                <TeamAttendance />
              </PermissionRoute>
            }
          />
          <Route
            path="/leave/team"
            element={
              <PermissionRoute permission="leave.team_requests" moduleKey="leave_management">
                <TeamLeaveRequests />
              </PermissionRoute>
            }
          />
          <Route
            path="/hr-analytics/workforce"
            element={
              <PermissionRoute permission="analytics.workforce" moduleKey="analytics">
                <WorkforceInsights />
              </PermissionRoute>
            }
          />
          <Route
            path="/hr-analytics/calendar"
            element={
              <PermissionRoute permission="analytics.workforce_calendar" moduleKey="analytics">
                <WorkforceCalendar />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports/attendance"
            element={
              <PermissionRoute permission="report.attendance" moduleKey="reports">
                <AttendanceReports />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports/leave"
            element={
              <PermissionRoute permission="report.leave" moduleKey="reports">
                <LeaveReports />
              </PermissionRoute>
            }
          />
          <Route
            path="/reports/department"
            element={
              <PermissionRoute permission="report.department" moduleKey="reports">
                <DepartmentReports />
              </PermissionRoute>
            }
          />

          {/* Legacy Master Section Redirects */}
          <Route path="/master" element={<Navigate to="/employees" replace />} />
          <Route path="/master/department" element={<Navigate to="/organization/departments" replace />} />
          <Route
            path="/master/department/:deptName"
            element={
              <PermissionRoute permission={["organization.departments", "employee.department"]} moduleKey="organization_entities">
                <DepartmentDetails />
              </PermissionRoute>
            }
          />
          <Route path="/master/leave-entitlement" element={<Navigate to="/leave/entitlement" replace />} />
          <Route path="/master/designation" element={<MasterPlaceholder title="Designation" />} />
          <Route path="/master/role" element={<Navigate to="/organization/roles" replace />} />

          {/* Outstation Management */}
          <Route
            path="/outstation"
            element={
              <PermissionRoute permission="outstation.dashboard" moduleKey="outstation">
                <OutstationDashboard />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/assignment"
            element={
              <PermissionRoute permission="outstation.assignment" moduleKey="outstation">
                <OutstationAssignment />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/my"
            element={
              <PermissionRoute permission="outstation.my" moduleKey="outstation" allowStandardEmployee>
                <MyOutstation />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/my-calendar"
            element={
              <PermissionRoute permission="outstation.my_calendar" moduleKey="outstation" allowStandardEmployee>
                <OutstationCalendar onlyMine={true} />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/my_calendar"
            element={
              <PermissionRoute permission="outstation.my_calendar" moduleKey="outstation" allowStandardEmployee>
                <OutstationCalendar onlyMine={true} />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/calendar"
            element={
              <PermissionRoute permission="outstation.calendar" moduleKey="outstation">
                <OutstationCalendar />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/analytics"
            element={
              <PermissionRoute permission="outstation.analytics" moduleKey="outstation">
                <OutstationAnalytics />
              </PermissionRoute>
            }
          />
          <Route
            path="/outstation/reports"
            element={
              <PermissionRoute permission="report.outstation" moduleKey="outstation">
                <OutstationReports />
              </PermissionRoute>
            }
          />

          <Route path="*" element={<NotFound />} />
        </Routes>
      </AppLayout>
      </ErrorBoundary>
      </NotificationProvider>
      </CompanyProvider>
    </RoleProvider>
  );
}

function AuthRecoveryListener() {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    // Check if URL has password recovery hash or search params
    const hash = window.location.hash || "";
    const search = window.location.search || "";
    const isRecovery =
      hash.includes("type=recovery") ||
      (hash.includes("access_token=") && hash.includes("type=recovery")) ||
      search.includes("type=recovery");

    if (isRecovery && location.pathname !== "/reset-password") {
      navigate(`/reset-password${search}${hash}`, { replace: true });
    }
  }, [navigate, location.pathname, location.search, location.hash]);

  useEffect(() => {
    // Listen to Supabase auth events once
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") {
        if (window.location.pathname !== "/reset-password") {
          navigate("/reset-password", { replace: true });
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [navigate]);

  return null;
}

function AuthRoute() {
  const { user, loading } = useAuth();
  const hash = window.location.hash || "";
  const search = window.location.search || "";

  if (
    hash.includes("type=recovery") ||
    hash.includes("access_token=") ||
    search.includes("type=recovery")
  ) {
    return <Navigate to={`/reset-password${search}${hash}`} replace />;
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="animate-spin rounded-full h-10 w-10 border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (user) return <Navigate to="/" replace />;
  return <Login />;
}

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <Analytics />
        <BrowserRouter>
          <AuthRecoveryListener />
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<AuthRoute />} />
              <Route path="/reset-password" element={<ResetPassword />} />
              {/* This code exists only to simulate browser tracking prevention behavior. */}
              <Route path="/tracking-test" element={<TrackingTest />} />
              <Route path="/*" element={<ProtectedRoutes />} />
            </Routes>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
