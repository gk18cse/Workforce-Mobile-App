import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  departmentsApi,
  type CreateDepartmentPayload,
  type ListDepartmentsParams,
  type UpdateDepartmentPayload,
} from './departmentsApi';

export function useDepartmentsList(params: ListDepartmentsParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  return useQuery({
    queryKey: ['departments', orgId, params],
    queryFn: () => departmentsApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useDepartmentMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['departments', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['users', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['projects', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['workflows', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateDepartmentPayload) => departmentsApi.create(payload),
    onSuccess: invalidateAll,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateDepartmentPayload }) =>
      departmentsApi.update(id, payload),
    onSuccess: invalidateAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => departmentsApi.remove(id),
    onSuccess: invalidateAll,
  });

  return {
    createMutation,
    updateMutation,
    deleteMutation,
  };
}
