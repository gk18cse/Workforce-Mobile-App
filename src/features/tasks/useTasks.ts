import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  tasksApi,
  type CreateTaskPayload,
  type ListTasksParams,
  type UpdateTaskPayload,
} from './tasksApi';

export function useTasksList(params: ListTasksParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  return useQuery({
    queryKey: ['tasks', orgId, userId, params],
    queryFn: () => tasksApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useTaskDetail(taskId: string | null) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  return useQuery({
    queryKey: ['task-detail', orgId, userId, taskId ?? 'none'],
    queryFn: () => tasksApi.getById(taskId!),
    enabled: status === 'authenticated' && Boolean(user) && Boolean(taskId),
  });
}

export function useTaskMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async (taskId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId] }),
      ...(taskId
        ? [queryClient.invalidateQueries({ queryKey: ['task-detail', orgId] })]
        : []),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: (payload: CreateTaskPayload) => tasksApi.create(payload),
    onSuccess: () => invalidateAll(),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: UpdateTaskPayload }) =>
      tasksApi.update(id, payload),
    onSuccess: (_data, vars) => invalidateAll(vars.id),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => tasksApi.remove(id),
    onSuccess: (_data, id) => invalidateAll(id),
  });

  const uploadAttachmentMutation = useMutation({
    mutationFn: ({ taskId, file }: { taskId: string; file: File }) =>
      tasksApi.uploadAttachment(taskId, file),
    onSuccess: (_data, vars) => invalidateAll(vars.taskId),
  });

  return {
    createMutation,
    updateMutation,
    deleteMutation,
    uploadAttachmentMutation,
  };
}
