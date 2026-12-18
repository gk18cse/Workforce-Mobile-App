import { apiClient } from '../../lib/apiClient';
import type { CalendarEventsResponse } from '../../types/workforce';

export interface CalendarEventsParams {
  startDate?: string;
  endDate?: string;
}

export const calendarApi = {
  getEvents(params: CalendarEventsParams = {}): Promise<CalendarEventsResponse> {
    const search = new URLSearchParams();
    if (params.startDate) search.set('startDate', params.startDate);
    if (params.endDate) search.set('endDate', params.endDate);
    const qs = search.toString();
    return apiClient.get<CalendarEventsResponse>(`/calendar/events${qs ? `?${qs}` : ''}`);
  },
};
