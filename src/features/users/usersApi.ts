import { apiClient } from '../../lib/apiClient';
import type { UserRole } from '../../types/auth';
import type {
  OrganizationUserSummary,
  PaginatedList,
  UserInvitationSummary,
} from '../../types/workforce';

export interface ListUsersParams {
  page?: number;
  limit?: number;
  role?: UserRole;
  departmentId?: string;
  isActive?: 'true' | 'false';
  search?: string;
}

export interface InviteUserPayload {
  email: string;
  role: UserRole;
  departmentId?: string | null;
}

export interface UpdateUserPayload {
  firstName?: string;
  lastName?: string;
  role?: UserRole;
  departmentId?: string | null;
  timezone?: string;
}

export const usersApi = {
  list(params: ListUsersParams = {}): Promise<PaginatedList<OrganizationUserSummary>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.role) search.set('role', params.role);
    if (params.departmentId) search.set('departmentId', params.departmentId);
    if (params.isActive !== undefined) search.set('isActive', params.isActive);
    if (params.search?.trim()) search.set('search', params.search.trim());
    const qs = search.toString();
    return apiClient.get<PaginatedList<OrganizationUserSummary>>(`/users${qs ? `?${qs}` : ''}`);
  },

  getById(id: string): Promise<{ user: OrganizationUserSummary }> {
    return apiClient.get<{ user: OrganizationUserSummary }>(`/users/${encodeURIComponent(id)}`);
  },

  invite(payload: InviteUserPayload): Promise<{ invitation: UserInvitationSummary }> {
    return apiClient.post<{ invitation: UserInvitationSummary }>('/users/invite', payload);
  },

  update(id: string, payload: UpdateUserPayload): Promise<{ user: OrganizationUserSummary }> {
    return apiClient.put<{ user: OrganizationUserSummary }>(
      `/users/${encodeURIComponent(id)}`,
      payload
    );
  },

  updateStatus(
    id: string,
    isActive: boolean
  ): Promise<{ user: OrganizationUserSummary }> {
    return apiClient.patch<{ user: OrganizationUserSummary }>(
      `/users/${encodeURIComponent(id)}/status`,
      { isActive }
    );
  },
};
