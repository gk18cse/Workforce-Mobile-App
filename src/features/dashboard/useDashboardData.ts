import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { useNotifications } from '../notifications/useNotifications';
import { dashboardApi } from './dashboardApi';

export function useDashboardData() {
  const { status, user } = useAuth();
  const isReady = status === 'authenticated' && Boolean(user);
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const isAdminOrManager = user?.role === 'ADMIN' || user?.role === 'MANAGER';
  const isAdmin = user?.role === 'ADMIN';
  const isEmployee = user?.role === 'EMPLOYEE';

  const analyticsQuery = useQuery({
    queryKey: ['dashboard', 'analytics', orgId, userId],
    queryFn: () => dashboardApi.getAnalyticsDashboard(),
    enabled: isReady,
  });

  const reportsQuery = useQuery({
    queryKey: ['dashboard', 'reports', orgId, userId],
    queryFn: () => dashboardApi.getAnalyticsReports(),
    enabled: isReady && isAdminOrManager,
  });

  const tasksQuery = useQuery({
    queryKey: ['dashboard', 'tasks', orgId, userId],
    queryFn: () => dashboardApi.listTasks(6),
    enabled: isReady,
  });

  const reviewTasksQuery = useQuery({
    queryKey: ['dashboard', 'tasks-in-review', orgId, userId],
    queryFn: () => dashboardApi.listTasks(5, 'IN_REVIEW'),
    enabled: isReady && isEmployee,
  });

  const projectsQuery = useQuery({
    queryKey: ['dashboard', 'projects', orgId, userId],
    queryFn: () => dashboardApi.listProjects(6),
    enabled: isReady,
  });

  const departmentsQuery = useQuery({
    queryKey: ['dashboard', 'departments', orgId, userId],
    queryFn: () => dashboardApi.listDepartments(8),
    enabled: isReady && isAdmin,
  });

  const usersQuery = useQuery({
    queryKey: ['dashboard', 'users', orgId, userId],
    queryFn: () => dashboardApi.listUsers(6),
    enabled: isReady && isAdminOrManager,
  });

  const approvalsQuery = useQuery({
    queryKey: ['dashboard', 'approvals', orgId, userId],
    queryFn: () => dashboardApi.listPendingApprovals(6),
    enabled: isReady && isAdminOrManager,
  });

  const issuesQuery = useQuery({
    queryKey: ['dashboard', 'issues', orgId, userId],
    queryFn: () => dashboardApi.listIssues(6),
    enabled: isReady,
  });

  const attendanceQuery = useQuery({
    queryKey: ['dashboard', 'attendance-today', orgId, userId],
    queryFn: () => dashboardApi.getTodayAttendance(),
    enabled: isReady,
  });

  const auditQuery = useQuery({
    queryKey: ['dashboard', 'audit', orgId, userId],
    queryFn: () => dashboardApi.listAuditActivity(6),
    enabled: isReady,
  });

  const calendarQuery = useQuery({
    queryKey: ['dashboard', 'calendar', orgId, userId],
    queryFn: () => dashboardApi.listUpcomingCalendarEvents(14),
    enabled: isReady,
  });

  const notificationsQuery = useNotifications(8);

  const refetchAll = async () => {
    await Promise.all([
      analyticsQuery.refetch(),
      tasksQuery.refetch(),
      projectsQuery.refetch(),
      issuesQuery.refetch(),
      attendanceQuery.refetch(),
      auditQuery.refetch(),
      calendarQuery.refetch(),
      notificationsQuery.refetch(),
      ...(isAdminOrManager
        ? [reportsQuery.refetch(), usersQuery.refetch(), approvalsQuery.refetch()]
        : []),
      ...(isAdmin ? [departmentsQuery.refetch()] : []),
      ...(isEmployee ? [reviewTasksQuery.refetch()] : []),
    ]);
  };

  return {
    analyticsQuery,
    reportsQuery,
    tasksQuery,
    reviewTasksQuery,
    projectsQuery,
    departmentsQuery,
    usersQuery,
    approvalsQuery,
    issuesQuery,
    attendanceQuery,
    auditQuery,
    calendarQuery,
    notificationsQuery,
    refetchAll,
  };
}
