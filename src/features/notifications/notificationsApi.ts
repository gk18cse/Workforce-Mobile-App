import { apiClient } from '../../lib/apiClient';
import type { MessageResponse } from '../../types/auth';
import type { NotificationsListResponse } from '../../types/workforce';

export const notificationsApi = {
  list(params?: { page?: number; limit?: number; isRead?: 'true' | 'false' }): Promise<NotificationsListResponse> {
    const search = new URLSearchParams();
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.isRead) search.set('isRead', params.isRead);
    const qs = search.toString();
    return apiClient.get<NotificationsListResponse>(`/notifications${qs ? `?${qs}` : ''}`);
  },

  markRead(notificationId: string): Promise<{ notification: { id: string; isRead: boolean } }> {
    return apiClient.patch<{ notification: { id: string; isRead: boolean } }>(
      `/notifications/${encodeURIComponent(notificationId)}/read`
    );
  },

  markAllRead(): Promise<MessageResponse & { count: number }> {
    return apiClient.patch<MessageResponse & { count: number }>('/notifications/read-all');
  },
};
