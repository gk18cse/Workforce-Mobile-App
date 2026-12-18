import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { notificationsApi, type ListNotificationsParams } from './notificationsApi';

export const notificationsQueryKey = (organizationId?: string, userId?: string, limit = 8) =>
  ['notifications', organizationId ?? 'anon', userId ?? 'anon', limit] as const;

export function useNotifications(limit = 8) {
  const { status, user } = useAuth();
  const queryClient = useQueryClient();
  const key = notificationsQueryKey(user?.organizationId, user?.id, limit);

  const query = useQuery({
    queryKey: key,
    queryFn: () => notificationsApi.list({ page: 1, limit }),
    enabled: status === 'authenticated' && Boolean(user),
  });

  const invalidateUserNotifications = async () => {
    await Promise.all([
      queryClient.invalidateQueries({
        queryKey: ['notifications', user?.organizationId ?? 'anon', user?.id ?? 'anon'],
      }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: invalidateUserNotifications,
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: invalidateUserNotifications,
  });

  return {
    ...query,
    markRead: markReadMutation.mutateAsync,
    markAllRead: markAllReadMutation.mutateAsync,
    isMarkingRead: markReadMutation.isPending || markAllReadMutation.isPending,
  };
}

export function useNotificationsCenter(params: ListNotificationsParams = {}) {
  const { status, user } = useAuth();
  const queryClient = useQueryClient();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  const query = useQuery({
    queryKey: ['notifications', orgId, userId, 'center', params],
    queryFn: () => notificationsApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });

  const invalidateUserNotifications = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['notifications', orgId, userId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: invalidateUserNotifications,
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: invalidateUserNotifications,
  });

  return {
    ...query,
    markReadMutation,
    markAllReadMutation,
  };
}
