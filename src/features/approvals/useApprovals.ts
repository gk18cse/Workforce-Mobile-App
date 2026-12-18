import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  approvalsApi,
  type ApprovalDecisionPayload,
  type ListApprovalsParams,
} from './approvalsApi';

export function useApprovalsList(params: ListApprovalsParams = {}) {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const isManagerOrAdmin = user?.role === 'ADMIN' || user?.role === 'MANAGER';

  return useQuery({
    queryKey: ['approvals', orgId, params],
    queryFn: () => approvalsApi.list(params),
    enabled: status === 'authenticated' && isManagerOrAdmin,
  });
}

export function useApprovalMutations() {
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  const decideMutation = useMutation({
    mutationFn: ({ id, payload }: { id: string; payload: ApprovalDecisionPayload }) =>
      approvalsApi.decide(id, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['approvals', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['tasks', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['task-detail', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['notifications', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
      ]);
    },
  });

  return {
    decideMutation,
  };
}
