import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import { notificationsApi } from './notificationsApi';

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

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications', user?.organizationId, user?.id] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications', user?.organizationId, user?.id] });
    },
  });

  return {
    ...query,
    markRead: markReadMutation.mutateAsync,
    markAllRead: markAllReadMutation.mutateAsync,
    isMarkingRead: markReadMutation.isPending || markAllReadMutation.isPending,
  };
}
