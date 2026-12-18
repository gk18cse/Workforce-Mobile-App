import { apiClient } from '../../lib/apiClient';
import type { DepartmentSummaryItem, PaginatedList } from '../../types/workforce';

export interface ListDepartmentsParams {
  page?: number;
  limit?: number;
  search?: string;
}

export interface CreateDepartmentPayload {
  name: string;
  code?: string | null;
  managerId?: string | null;
}

export interface UpdateDepartmentPayload {
  name?: string;
  code?: string | null;
  managerId?: string | null;
}

export const departmentsApi = {
  list(params: ListDepartmentsParams = {}): Promise<PaginatedList<DepartmentSummaryItem>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.search?.trim()) search.set('search', params.search.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<DepartmentSummaryItem>>(
      `/departments${qs ? `?${qs}` : ''}`
    );
  },

  getById(id: string): Promise<{ department: DepartmentSummaryItem }> {
    return apiClient.get<{ department: DepartmentSummaryItem }>(
      `/departments/${encodeURIComponent(id)}`
    );
  },

  create(payload: CreateDepartmentPayload): Promise<{ department: DepartmentSummaryItem }> {
    return apiClient.post<{ department: DepartmentSummaryItem }>('/departments', payload);
  },

  update(
    id: string,
    payload: UpdateDepartmentPayload
  ): Promise<{ department: DepartmentSummaryItem }> {
    return apiClient.put<{ department: DepartmentSummaryItem }>(
      `/departments/${encodeURIComponent(id)}`,
      payload
    );
  },

  remove(id: string): Promise<{ deleted: boolean }> {
    return apiClient.delete<{ deleted: boolean }>(`/departments/${encodeURIComponent(id)}`);
  },
};
