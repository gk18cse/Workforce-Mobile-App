import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { analyticsApi, type AnalyticsReportsParams } from './analyticsApi';

export function useAnalyticsDashboard() {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const role = user?.role ?? 'EMPLOYEE';

  return useQuery({
    queryKey: ['analytics', 'dashboard', orgId, userId, role],
    queryFn: () => analyticsApi.getDashboard(),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useAnalyticsReports(
  params: AnalyticsReportsParams = {},
  options: { enabled?: boolean } = {}
) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const role = user?.role ?? 'EMPLOYEE';
  const isManagerOrAdmin = role === 'ADMIN' || role === 'MANAGER';

  return useQuery({
    queryKey: ['analytics', 'reports', orgId, userId, role, params],
    queryFn: () => analyticsApi.getReports(params),
    enabled:
      status === 'authenticated' &&
      Boolean(user) &&
      isManagerOrAdmin &&
      (options.enabled ?? true),
  });
}
