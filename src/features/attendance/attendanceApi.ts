import { apiClient } from '../../lib/apiClient';
import type {
  AttendanceHistoryItem,
  AttendanceSessionItem,
  AttendanceTodayResponse,
  PaginatedList,
} from '../../types/workforce';

export interface AttendanceHistoryParams {
  page?: number;
  limit?: number;
  userId?: string;
  startDate?: string;
  endDate?: string;
}

export interface CheckInPayload {
  timezone?: string;
  notes?: string | null;
}

export interface CheckOutPayload {
  notes?: string | null;
}

export const attendanceApi = {
  getToday(): Promise<AttendanceTodayResponse> {
    return apiClient.get<AttendanceTodayResponse>('/attendance/today');
  },

  getHistory(params: AttendanceHistoryParams = {}): Promise<PaginatedList<AttendanceHistoryItem>> {
    const search = new URLSearchParams();
    if (params.page) search.set('page', String(params.page));
    if (params.limit) search.set('limit', String(params.limit));
    if (params.userId) search.set('userId', params.userId);
    if (params.startDate) search.set('startDate', params.startDate);
    if (params.endDate) search.set('endDate', params.endDate);
    const qs = search.toString();
    return apiClient.get<PaginatedList<AttendanceHistoryItem>>(
      `/attendance/history${qs ? `?${qs}` : ''}`
    );
  },

  checkIn(payload: CheckInPayload = {}): Promise<{ session: AttendanceSessionItem }> {
    return apiClient.post<{ session: AttendanceSessionItem }>('/attendance/check-in', payload);
  },

  checkOut(payload: CheckOutPayload = {}): Promise<{ session: AttendanceSessionItem }> {
    return apiClient.post<{ session: AttendanceSessionItem }>('/attendance/check-out', payload);
  },
};
