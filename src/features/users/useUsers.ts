import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  usersApi,
  type InviteUserPayload,
  type ListUsersParams,
  type UpdateUserPayload,
} from './usersApi';

export function useUsersList(params: ListUsersParams) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const canReadUsers = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  return useQuery({
    queryKey: ['users', orgId, params],
    queryFn: () => usersApi.list(params),
    enabled: status === 'authenticated' && canReadUsers,
  });
}

export function useUserMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['users', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['departments', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const inviteMutation = useMutation({
    mutationFn: (payload: InviteUserPayload) => usersApi.invite(payload),
    onSuccess: invalidateAll,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateUserPayload }) =>
      usersApi.update(id, payload),
    onSuccess: invalidateAll,
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      usersApi.updateStatus(id, isActive),
    onSuccess: invalidateAll,
  });

  return {
    inviteMutation,
    updateMutation,
    statusMutation,
  };
}
