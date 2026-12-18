import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { calendarApi, type CalendarEventsParams } from './calendarApi';

export function useCalendarEvents(
  params: CalendarEventsParams,
  options: { enabled?: boolean } = {}
) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const role = user?.role ?? 'EMPLOYEE';

  return useQuery({
    queryKey: ['calendar', 'events', orgId, userId, role, params],
    queryFn: () => calendarApi.getEvents(params),
    enabled: status === 'authenticated' && Boolean(user) && (options.enabled ?? true),
  });
}
