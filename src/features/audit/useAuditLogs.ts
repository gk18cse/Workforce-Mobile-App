import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { auditApi, type ListAuditLogsParams } from './auditApi';

export function useAuditLogs(
  params: ListAuditLogsParams = {},
  options: { enabled?: boolean } = {}
) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const role = user?.role ?? 'EMPLOYEE';
  const isManagerOrAdmin = role === 'ADMIN' || role === 'MANAGER';

  // Client defense-in-depth: Employees only inspect task activity scoped by the backend.
  const sanitizedParams: ListAuditLogsParams = {
    ...params,
    entityType: isManagerOrAdmin ? params.entityType : undefined,
    actorId: isManagerOrAdmin ? params.actorId : undefined,
  };

  return useQuery({
    queryKey: ['audit', orgId, userId, role, sanitizedParams],
    queryFn: () => auditApi.list(sanitizedParams),
    enabled: status === 'authenticated' && Boolean(user) && (options.enabled ?? true),
  });
}
