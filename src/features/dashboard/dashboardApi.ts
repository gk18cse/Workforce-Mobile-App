import { apiClient } from '../../lib/apiClient';
import type {
  AnalyticsReportsData,
  ApprovalItem,
  AttendanceTodayResponse,
  AuditActivityItem,
  CalendarEventsResponse,
  DashboardAnalytics,
  DepartmentSummaryItem,
  IssueItem,
  OrganizationUserSummary,
  PaginatedList,
  ProjectSummary,
  TaskSummary,
} from '../../types/workforce';

export const dashboardApi = {
  getAnalyticsDashboard(): Promise<DashboardAnalytics> {
    return apiClient.get<DashboardAnalytics>('/analytics/dashboard');
  },

  getAnalyticsReports(params?: { startDate?: string; endDate?: string }): Promise<AnalyticsReportsData> {
    const search = new URLSearchParams();
    if (params?.startDate) search.set('startDate', params.startDate);
    if (params?.endDate) search.set('endDate', params.endDate);
    const qs = search.toString();
    return apiClient.get<AnalyticsReportsData>(`/analytics/reports${qs ? `?${qs}` : ''}`);
  },

  listTasks(limit = 6, status?: string): Promise<PaginatedList<TaskSummary>> {
    const search = new URLSearchParams({ page: '1', limit: String(limit) });
    if (status) search.set('status', status);
    return apiClient.get<PaginatedList<TaskSummary>>(`/tasks?${search.toString()}`);
  },

  listProjects(limit = 6): Promise<PaginatedList<ProjectSummary>> {
    return apiClient.get<PaginatedList<ProjectSummary>>(`/projects?page=1&limit=${limit}`);
  },

  listDepartments(limit = 8): Promise<PaginatedList<DepartmentSummaryItem>> {
    return apiClient.get<PaginatedList<DepartmentSummaryItem>>(`/departments?page=1&limit=${limit}`);
  },

  listUsers(limit = 6): Promise<PaginatedList<OrganizationUserSummary>> {
    return apiClient.get<PaginatedList<OrganizationUserSummary>>(`/users?page=1&limit=${limit}`);
  },

  listPendingApprovals(limit = 6): Promise<PaginatedList<ApprovalItem>> {
    return apiClient.get<PaginatedList<ApprovalItem>>(`/approvals?status=PENDING&page=1&limit=${limit}`);
  },

  listIssues(limit = 6): Promise<PaginatedList<IssueItem>> {
    return apiClient.get<PaginatedList<IssueItem>>(`/issues?page=1&limit=${limit}`);
  },

  getTodayAttendance(): Promise<AttendanceTodayResponse> {
    return apiClient.get<AttendanceTodayResponse>('/attendance/today');
  },

  listAuditActivity(limit = 6): Promise<PaginatedList<AuditActivityItem>> {
    return apiClient.get<PaginatedList<AuditActivityItem>>(`/audit?page=1&limit=${limit}`);
  },

  listUpcomingCalendarEvents(daysAhead = 14): Promise<CalendarEventsResponse> {
    const now = new Date();
    const end = new Date(now.getTime() + daysAhead * 24 * 60 * 60 * 1000);
    const search = new URLSearchParams({
      startDate: now.toISOString(),
      endDate: end.toISOString(),
    });
    return apiClient.get<CalendarEventsResponse>(`/calendar/events?${search.toString()}`);
  },
};
