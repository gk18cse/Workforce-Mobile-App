import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  attendanceApi,
  type AttendanceHistoryParams,
  type CheckInPayload,
  type CheckOutPayload,
} from './attendanceApi';

export function useTodayAttendance() {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  return useQuery({
    queryKey: ['attendance', 'today', orgId, userId],
    queryFn: () => attendanceApi.getToday(),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useAttendanceHistory(
  params: AttendanceHistoryParams,
  options: { enabled?: boolean } = {}
) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  // Client defense-in-depth: never send another user's userId when role is EMPLOYEE.
  const sanitizedParams: AttendanceHistoryParams = {
    ...params,
    userId: isManagerOrAdmin ? params.userId : undefined,
  };

  return useQuery({
    queryKey: ['attendance', 'history', orgId, userId, sanitizedParams],
    queryFn: () => attendanceApi.getHistory(sanitizedParams),
    enabled: status === 'authenticated' && Boolean(user) && (options.enabled ?? true),
  });
}

export function useAttendanceMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['attendance', 'today', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['attendance', 'history', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const checkInMutation = useMutation({
    mutationFn: (payload: CheckInPayload) => attendanceApi.checkIn(payload),
    onSuccess: invalidateAll,
  });

  const checkOutMutation = useMutation({
    mutationFn: (payload: CheckOutPayload) => attendanceApi.checkOut(payload),
    onSuccess: invalidateAll,
  });

  return {
    checkInMutation,
    checkOutMutation,
  };
}
