import { apiClient } from '../../lib/apiClient';
import type { PaginatedList, WorkflowSummary } from '../../types/workforce';

export interface ListWorkflowsParams {
  page?: number;
  limit?: number;
  isActive?: 'true' | 'false';
  departmentId?: string;
  search?: string;
}

export interface WorkflowStagePayload {
  id?: string;
  name: string;
  description?: string | null;
  orderIndex: number;
  color: string;
  isInitial: boolean;
  isFinal: boolean;
  requiresApproval: boolean;
}

export interface CreateWorkflowPayload {
  name: string;
  description?: string | null;
  departmentId?: string | null;
  isActive: boolean;
  isTemplate: boolean;
  stages: WorkflowStagePayload[];
}

export interface UpdateWorkflowPayload {
  name?: string;
  description?: string | null;
  departmentId?: string | null;
  isActive?: boolean;
  isTemplate?: boolean;
  stages?: WorkflowStagePayload[];
}

export interface DeleteWorkflowResponse {
  deleted: boolean;
  softDeactivated?: boolean;
  workflow?: WorkflowSummary;
}

export const workflowsApi = {
  list(params: ListWorkflowsParams = {}): Promise<PaginatedList<WorkflowSummary>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.isActive !== undefined) search.set('isActive', params.isActive);
    if (params.departmentId) search.set('departmentId', params.departmentId);
    if (params.search?.trim()) search.set('search', params.search.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<WorkflowSummary>>(`/workflows${qs ? `?${qs}` : ''}`);
  },

  getById(id: string): Promise<{ workflow: WorkflowSummary }> {
    return apiClient.get<{ workflow: WorkflowSummary }>(`/workflows/${encodeURIComponent(id)}`);
  },

  create(payload: CreateWorkflowPayload): Promise<{ workflow: WorkflowSummary }> {
    return apiClient.post<{ workflow: WorkflowSummary }>('/workflows', payload);
  },

  update(id: string, payload: UpdateWorkflowPayload): Promise<{ workflow: WorkflowSummary }> {
    return apiClient.put<{ workflow: WorkflowSummary }>(
      `/workflows/${encodeURIComponent(id)}`,
      payload
    );
  },

  reorderStages(id: string, stageIds: string[]): Promise<{ workflow: WorkflowSummary }> {
    return apiClient.put<{ workflow: WorkflowSummary }>(
      `/workflows/${encodeURIComponent(id)}/stages/reorder`,
      { stageIds }
    );
  },

  remove(id: string): Promise<DeleteWorkflowResponse> {
    return apiClient.delete<DeleteWorkflowResponse>(`/workflows/${encodeURIComponent(id)}`);
  },
};
