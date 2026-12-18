import { apiClient } from '../../lib/apiClient';
import type { AuditActivityItem, PaginatedList } from '../../types/workforce';

export interface ListAuditLogsParams {
  page?: number;
  limit?: number;
  entityType?: string;
  entityId?: string;
  action?: string;
  actorId?: string;
}

export const auditApi = {
  list(params: ListAuditLogsParams = {}): Promise<PaginatedList<AuditActivityItem>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.entityType?.trim()) search.set('entityType', params.entityType.trim());
    if (params.entityId?.trim()) search.set('entityId', params.entityId.trim());
    if (params.action?.trim()) search.set('action', params.action.trim());
    if (params.actorId?.trim()) search.set('actorId', params.actorId.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<AuditActivityItem>>(`/audit${qs ? `?${qs}` : ''}`);
  },
};
