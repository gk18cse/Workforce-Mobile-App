import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  projectsApi,
  type CreateProjectPayload,
  type ListProjectsParams,
  type UpdateProjectPayload,
} from './projectsApi';

export function useProjectsList(params: ListProjectsParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  return useQuery({
    queryKey: ['projects', orgId, params],
    queryFn: () => projectsApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useProjectMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['projects', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['departments', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateProjectPayload) => projectsApi.create(payload),
    onSuccess: invalidateAll,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateProjectPayload }) =>
      projectsApi.update(id, payload),
    onSuccess: invalidateAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => projectsApi.remove(id),
    onSuccess: invalidateAll,
  });

  return {
    createMutation,
    updateMutation,
    deleteMutation,
  };
}
