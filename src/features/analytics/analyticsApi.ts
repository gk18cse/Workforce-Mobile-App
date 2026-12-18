import { apiClient } from '../../lib/apiClient';
import type { AnalyticsReportsData, DashboardAnalytics } from '../../types/workforce';

export interface AnalyticsReportsParams {
  startDate?: string;
  endDate?: string;
  departmentId?: string;
}

export const analyticsApi = {
  getDashboard(): Promise<DashboardAnalytics> {
    return apiClient.get<DashboardAnalytics>('/analytics/dashboard');
  },

  getReports(params: AnalyticsReportsParams = {}): Promise<AnalyticsReportsData> {
    const search = new URLSearchParams();
    if (params.startDate) search.set('startDate', params.startDate);
    if (params.endDate) search.set('endDate', params.endDate);
    if (params.departmentId) search.set('departmentId', params.departmentId);
    const qs = search.toString();
    return apiClient.get<AnalyticsReportsData>(`/analytics/reports${qs ? `?${qs}` : ''}`);
  },
};
