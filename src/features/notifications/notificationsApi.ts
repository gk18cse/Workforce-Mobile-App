import { apiClient } from '../../lib/apiClient';
import type { NotificationItem, NotificationsListResponse } from '../../types/workforce';

export interface ListNotificationsParams {
  page?: number;
  limit?: number;
  isRead?: 'true' | 'false';
}

export const notificationsApi = {
  list(params?: ListNotificationsParams): Promise<NotificationsListResponse> {
    const search = new URLSearchParams();
    if (params?.page) search.set('page', String(params.page));
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.isRead) search.set('isRead', params.isRead);
    const qs = search.toString();
    return apiClient.get<NotificationsListResponse>(`/notifications${qs ? `?${qs}` : ''}`);
  },

  markRead(notificationId: string): Promise<{ notification: NotificationItem }> {
    return apiClient.patch<{ notification: NotificationItem }>(
      `/notifications/${encodeURIComponent(notificationId)}/read`
    );
  },

  markAllRead(): Promise<{ updatedCount: number; message?: string }> {
    return apiClient.patch<{ updatedCount: number; message?: string }>('/notifications/read-all');
  },
};
