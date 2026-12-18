import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  issuesApi,
  type CreateIssuePayload,
  type ListIssuesParams,
  type ResolveIssuePayload,
} from './issuesApi';

export function useIssuesList(params: ListIssuesParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  return useQuery({
    queryKey: ['issues', orgId, userId, params],
    queryFn: () => issuesApi.list(params),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useIssueMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const invalidateAll = async (taskId?: string) => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['issues', orgId] }),
      queryClient.invalidateQueries({ queryKey: ['tasks', orgId] }),
      ...(taskId
        ? [queryClient.invalidateQueries({ queryKey: ['task-detail', orgId, taskId] })]
        : []),
      queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
    ]);
  };

  const createMutation = useMutation({
    mutationFn: ({ taskId, payload }: { taskId: string; payload: CreateIssuePayload }) =>
      issuesApi.createForTask(taskId, payload),
    onSuccess: (_data, vars) => invalidateAll(vars.taskId),
  });

  const resolveMutation = useMutation({
    mutationFn: ({ issueId, payload }: { issueId: string; payload: ResolveIssuePayload }) =>
      issuesApi.resolve(issueId, payload),
    onSuccess: (res) => invalidateAll(res.issue.taskId),
  });

  return {
    createMutation,
    resolveMutation,
  };
}
