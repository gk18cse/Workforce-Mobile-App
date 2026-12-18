import { apiClient } from '../../lib/apiClient';
import type { ApprovalItem, ApprovalStatus, PaginatedList } from '../../types/workforce';

export interface ListApprovalsParams {
  page?: number;
  limit?: number;
  status?: ApprovalStatus;
  taskId?: string;
}

export interface ApprovalDecisionPayload {
  decision: 'APPROVED' | 'REJECTED';
  comments?: string | null;
}

export const approvalsApi = {
  list(params: ListApprovalsParams = {}): Promise<PaginatedList<ApprovalItem>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.status) search.set('status', params.status);
    if (params.taskId) search.set('taskId', params.taskId);
    const qs = search.toString();
    return apiClient.get<PaginatedList<ApprovalItem>>(`/approvals${qs ? `?${qs}` : ''}`);
  },

  decide(id: string, payload: ApprovalDecisionPayload): Promise<{ approval: ApprovalItem }> {
    return apiClient.put<{ approval: ApprovalItem }>(
      `/approvals/${encodeURIComponent(id)}/decision`,
      payload
    );
  },
};
