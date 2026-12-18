import { apiClient } from '../../lib/apiClient';
import type { PaginatedList, ProjectStatus, ProjectSummary } from '../../types/workforce';

export interface ListProjectsParams {
  page?: number;
  limit?: number;
  status?: ProjectStatus;
  departmentId?: string;
  search?: string;
}

export interface CreateProjectPayload {
  name: string;
  description?: string | null;
  departmentId?: string | null;
  managerId?: string | null;
  status?: ProjectStatus;
  startDate?: string | null;
  deadline?: string | null;
}

export interface UpdateProjectPayload {
  name?: string;
  description?: string | null;
  departmentId?: string | null;
  managerId?: string | null;
  status?: ProjectStatus;
  startDate?: string | null;
  deadline?: string | null;
}

export const projectsApi = {
  list(params: ListProjectsParams = {}): Promise<PaginatedList<ProjectSummary>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.status) search.set('status', params.status);
    if (params.departmentId) search.set('departmentId', params.departmentId);
    if (params.search?.trim()) search.set('search', params.search.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<ProjectSummary>>(`/projects${qs ? `?${qs}` : ''}`);
  },

  getById(id: string): Promise<{ project: ProjectSummary }> {
    return apiClient.get<{ project: ProjectSummary }>(`/projects/${encodeURIComponent(id)}`);
  },

  create(payload: CreateProjectPayload): Promise<{ project: ProjectSummary }> {
    return apiClient.post<{ project: ProjectSummary }>('/projects', payload);
  },

  update(id: string, payload: UpdateProjectPayload): Promise<{ project: ProjectSummary }> {
    return apiClient.put<{ project: ProjectSummary }>(
      `/projects/${encodeURIComponent(id)}`,
      payload
    );
  },

  remove(id: string): Promise<{ deleted: boolean }> {
    return apiClient.delete<{ deleted: boolean }>(`/projects/${encodeURIComponent(id)}`);
  },
};
