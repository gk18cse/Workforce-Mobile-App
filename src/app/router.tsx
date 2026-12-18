import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { AcceptInvitePage } from '../features/auth/pages/AcceptInvitePage';
import { ForgotPasswordPage } from '../features/auth/pages/ForgotPasswordPage';
import { LoginPage } from '../features/auth/pages/LoginPage';
import { RegisterOrgPage } from '../features/auth/pages/RegisterOrgPage';
import { ResetPasswordPage } from '../features/auth/pages/ResetPasswordPage';
import { GuestOnlyRoute, ProtectedRoute } from './ProtectedRoute';

const MainLayout = lazy(() =>
  import('../components/layout/MainLayout').then((m) => ({ default: m.MainLayout }))
);
const DashboardRouterPage = lazy(() =>
  import('../features/dashboard/DashboardRouterPage').then((m) => ({ default: m.DashboardRouterPage }))
);
const UsersPage = lazy(() =>
  import('../features/users/UsersPage').then((m) => ({ default: m.UsersPage }))
);
const DepartmentsPage = lazy(() =>
  import('../features/departments/DepartmentsPage').then((m) => ({ default: m.DepartmentsPage }))
);
const ProjectsPage = lazy(() =>
  import('../features/projects/ProjectsPage').then((m) => ({ default: m.ProjectsPage }))
);
const WorkflowsPage = lazy(() =>
  import('../features/workflows/WorkflowsPage').then((m) => ({ default: m.WorkflowsPage }))
);
const TasksPage = lazy(() =>
  import('../features/tasks/TasksPage').then((m) => ({ default: m.TasksPage }))
);
const IssuesPage = lazy(() =>
  import('../features/issues/IssuesPage').then((m) => ({ default: m.IssuesPage }))
);
const ApprovalsPage = lazy(() =>
  import('../features/approvals/ApprovalsPage').then((m) => ({ default: m.ApprovalsPage }))
);
const AttendancePage = lazy(() =>
  import('../features/attendance/AttendancePage').then((m) => ({ default: m.AttendancePage }))
);
const NotificationsPage = lazy(() =>
  import('../features/notifications/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  }))
);
const CalendarPage = lazy(() =>
  import('../features/calendar/CalendarPage').then((m) => ({ default: m.CalendarPage }))
);
const AuditLogPage = lazy(() =>
  import('../features/audit/AuditLogPage').then((m) => ({ default: m.AuditLogPage }))
);
const AnalyticsPage = lazy(() =>
  import('../features/analytics/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage }))
);
const SettingsPage = lazy(() =>
  import('../features/settings/SettingsPage').then((m) => ({ default: m.SettingsPage }))
);

export function AppRoutes() {
  return (
    <Suspense fallback={<LoadingIndicator fullScreen label="Loading workspace..." />}>
      <Routes>
        <Route
          path="/login"
          element={
            <GuestOnlyRoute>
              <LoginPage />
            </GuestOnlyRoute>
          }
        />
        <Route
          path="/register-org"
          element={
            <GuestOnlyRoute>
              <RegisterOrgPage />
            </GuestOnlyRoute>
          }
        />
        <Route
          path="/accept-invite"
          element={
            <GuestOnlyRoute>
              <AcceptInvitePage />
            </GuestOnlyRoute>
          }
        />
        <Route path="/forgot-password" element={<ForgotPasswordPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Authenticated Application Shell */}
        <Route element={<ProtectedRoute />}>
          <Route element={<MainLayout />}>
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
            <Route path="/dashboard" element={<DashboardRouterPage />} />

            <Route
              element={
                <ProtectedRoute
                  allowedRoles={['ADMIN', 'MANAGER']}
                  unauthorizedRedirectTo="/dashboard"
                />
              }
            >
              <Route path="/users" element={<UsersPage />} />
              <Route path="/approvals" element={<ApprovalsPage />} />
              <Route path="/analytics" element={<AnalyticsPage />} />
            </Route>

            <Route
              element={
                <ProtectedRoute allowedRoles={['ADMIN']} unauthorizedRedirectTo="/dashboard" />
              }
            >
              <Route path="/departments" element={<DepartmentsPage />} />
            </Route>

            <Route path="/projects" element={<ProjectsPage />} />
            <Route path="/workflows" element={<WorkflowsPage />} />
            <Route path="/tasks" element={<TasksPage />} />
            <Route path="/issues" element={<IssuesPage />} />
            <Route path="/calendar" element={<CalendarPage />} />
            <Route path="/attendance" element={<AttendancePage />} />
            <Route path="/audit-log" element={<AuditLogPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  );
}
