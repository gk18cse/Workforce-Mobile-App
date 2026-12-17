import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { LoadingIndicator } from '../components/ui/LoadingIndicator';
import { GuestOnlyRoute, ProtectedRoute } from './ProtectedRoute';

const LoginPage = lazy(() => import('../features/auth/pages/LoginPage').then((m) => ({ default: m.LoginPage })));
const RegisterOrgPage = lazy(() =>
  import('../features/auth/pages/RegisterOrgPage').then((m) => ({ default: m.RegisterOrgPage }))
);
const AcceptInvitePage = lazy(() =>
  import('../features/auth/pages/AcceptInvitePage').then((m) => ({ default: m.AcceptInvitePage }))
);
const ForgotPasswordPage = lazy(() =>
  import('../features/auth/pages/ForgotPasswordPage').then((m) => ({ default: m.ForgotPasswordPage }))
);
const ResetPasswordPage = lazy(() =>
  import('../features/auth/pages/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);

const MainLayout = lazy(() =>
  import('../components/layout/MainLayout').then((m) => ({ default: m.MainLayout }))
);
const DashboardRouterPage = lazy(() =>
  import('../features/dashboard/DashboardRouterPage').then((m) => ({ default: m.DashboardRouterPage }))
);
const ModuleWorkspacePage = lazy(() =>
  import('../features/dashboard/ModuleWorkspacePage').then((m) => ({ default: m.ModuleWorkspacePage }))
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
              <Route
                path="/users"
                element={
                  <ModuleWorkspacePage
                    title="Users & Invitations"
                    description="Invite organization members, manage roles, and control active access."
                    endpointSummary="/api/v1/users"
                  />
                }
              />
              <Route
                path="/approvals"
                element={
                  <ModuleWorkspacePage
                    title="Approvals Queue"
                    description="Inspect and decide pending stage-gate approvals."
                    endpointSummary="/api/v1/approvals"
                  />
                }
              />
              <Route
                path="/analytics"
                element={
                  <ModuleWorkspacePage
                    title="Analytics & Reports"
                    description="Department productivity metrics and historical period summaries."
                    endpointSummary="/api/v1/analytics/reports"
                  />
                }
              />
            </Route>

            <Route
              element={
                <ProtectedRoute allowedRoles={['ADMIN']} unauthorizedRedirectTo="/dashboard" />
              }
            >
              <Route
                path="/departments"
                element={
                  <ModuleWorkspacePage
                    title="Departments"
                    description="Configure organizational units and department leads."
                    endpointSummary="/api/v1/departments"
                  />
                }
              />
            </Route>

            <Route
              path="/projects"
              element={
                <ModuleWorkspacePage
                  title="Projects"
                  description="Manage organization project timelines and managers."
                  endpointSummary="/api/v1/projects"
                />
              }
            />
            <Route
              path="/workflows"
              element={
                <ModuleWorkspacePage
                  title="Workflows"
                  description="Configure ordered workflow stages and approval gates."
                  endpointSummary="/api/v1/workflows"
                />
              }
            />
            <Route
              path="/tasks"
              element={
                <ModuleWorkspacePage
                  title="Tasks & Execution"
                  description="Create, update, attach files, and progress tasks through stages."
                  endpointSummary="/api/v1/tasks"
                />
              }
            />
            <Route
              path="/issues"
              element={
                <ModuleWorkspacePage
                  title="Issues & Blockers"
                  description="Report and resolve task blockers."
                  endpointSummary="/api/v1/issues"
                />
              }
            />
            <Route
              path="/calendar"
              element={
                <ModuleWorkspacePage
                  title="Calendar & Milestones"
                  description="Track upcoming task due dates, project deadlines, and approvals."
                  endpointSummary="/api/v1/calendar/events"
                />
              }
            />
            <Route
              path="/attendance"
              element={
                <ModuleWorkspacePage
                  title="Attendance & Time Tracking"
                  description="Timezone-aware check-in, check-out, and shift history."
                  endpointSummary="/api/v1/attendance"
                />
              }
            />
            <Route
              path="/audit-log"
              element={
                <ModuleWorkspacePage
                  title="Activity & Audit Log"
                  description="Traceable activity and compliance audit records."
                  endpointSummary="/api/v1/audit"
                />
              }
            />
            <Route
              path="/notifications"
              element={
                <ModuleWorkspacePage
                  title="Notifications Center"
                  description="View all persisted notifications and manage read state."
                  endpointSummary="/api/v1/notifications"
                />
              }
            />
            <Route
              path="/settings"
              element={
                <ModuleWorkspacePage
                  title="Account & Organization Settings"
                  description="Manage user profile, preferences, password, and organization metadata."
                  endpointSummary="/api/v1/settings"
                />
              }
            />
          </Route>
        </Route>

        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  );
}
