import { apiClient } from '../../lib/apiClient';
import type { IssueItem, IssuePriority, IssueStatus, PaginatedList } from '../../types/workforce';

export interface ListIssuesParams {
  page?: number;
  limit?: number;
  status?: IssueStatus;
  priority?: IssuePriority;
  taskId?: string;
}

export interface CreateIssuePayload {
  title: string;
  description: string;
  priority: IssuePriority;
}

export interface ResolveIssuePayload {
  resolutionDetails: string;
  status: 'RESOLVED' | 'CLOSED';
}

export const issuesApi = {
  list(params: ListIssuesParams = {}): Promise<PaginatedList<IssueItem>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.status) search.set('status', params.status);
    if (params.priority) search.set('priority', params.priority);
    if (params.taskId) search.set('taskId', params.taskId);
    const qs = search.toString();
    return apiClient.get<PaginatedList<IssueItem>>(`/issues${qs ? `?${qs}` : ''}`);
  },

  createForTask(taskId: string, payload: CreateIssuePayload): Promise<{ issue: IssueItem }> {
    return apiClient.post<{ issue: IssueItem }>(
      `/issues/tasks/${encodeURIComponent(taskId)}/issues`,
      payload
    );
  },

  resolve(issueId: string, payload: ResolveIssuePayload): Promise<{ issue: IssueItem }> {
    return apiClient.put<{ issue: IssueItem }>(
      `/issues/${encodeURIComponent(issueId)}/resolve`,
      payload
    );
  },
};
