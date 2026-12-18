import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  workflowsApi,
  type CreateWorkflowPayload,
  type ListWorkflowsParams,
  type UpdateWorkflowPayload,
} from './workflowsApi';

export function useWorkflowsList(params: ListWorkflowsParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  return useQuery({
    queryKey: ['workflows', orgId, params],
    queryFn: () => workflowsApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useWorkflowMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['workflows', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateWorkflowPayload) => workflowsApi.create(payload),
    onSuccess: invalidateAll,
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateWorkflowPayload }) =>
      workflowsApi.update(id, payload),
    onSuccess: invalidateAll,
  });

  const reorderMutation = useMutation({
    mutationFn: ({ id, stageIds }: { id: string; stageIds: string[] }) =>
      workflowsApi.reorderStages(id, stageIds),
    onSuccess: invalidateAll,
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => workflowsApi.remove(id),
    onSuccess: invalidateAll,
  });

  return {
    createMutation,
    updateMutation,
    reorderMutation,
    deleteMutation,
  };
}
