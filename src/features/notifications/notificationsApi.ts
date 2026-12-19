import { apiClient } from '../../lib/apiClient';
import type { NotificationItem, NotificationsListResponse } from '../../types/workforce';

export interface ListNotificationsParams {
  page?: number;
  limit?: number;
  isRead?: 'true' | 'false';
}

export type PushDevicePlatform = 'ANDROID' | 'WEB';

export interface RegisteredPushDeviceToken {
  id: string;
  platform: PushDevicePlatform;
  createdAt: string;
  updatedAt: string;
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

  registerPushToken(payload: {
    platform: PushDevicePlatform;
    token: string;
  }): Promise<{ deviceToken: RegisteredPushDeviceToken }> {
    return apiClient.post<{ deviceToken: RegisteredPushDeviceToken }>(
      '/notifications/push-token',
      payload
    );
  },

  unregisterPushToken(token: string): Promise<{ removed: boolean }> {
    return apiClient.delete<{ removed: boolean }>('/notifications/push-token', { token });
  },
};
