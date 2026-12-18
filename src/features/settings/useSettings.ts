import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../auth/useAuth';
import {
  settingsApi,
  type ChangePasswordPayload,
  type UpdateOrganizationPayload,
  type UpdateProfilePayload,
} from './settingsApi';

export function useProfileSettings() {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  return useQuery({
    queryKey: ['settings', 'profile', orgId, userId],
    queryFn: () => settingsApi.getProfile(),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useOrganizationSettings() {
  const { status, user } = useAuth();
  const orgId = user?.organizationId ?? 'anon';

  return useQuery({
    queryKey: ['settings', 'org', orgId],
    queryFn: () => settingsApi.getOrg(),
    enabled: status === 'authenticated' && Boolean(user),
  });
}

export function useSettingsMutations() {
  const queryClient = useQueryClient();
  const { user, reloadProfile } = useAuth();
  const orgId = user?.organizationId ?? 'anon';
  const userId = user?.id ?? 'anon';

  const updateProfileMutation = useMutation({
    mutationFn: (payload: UpdateProfilePayload) => settingsApi.updateProfile(payload),
    onSuccess: async (data) => {
      queryClient.setQueryData(['settings', 'profile', orgId, userId], data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'profile', orgId, userId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        reloadProfile(),
      ]);
    },
  });

  const changePasswordMutation = useMutation({
    mutationFn: (payload: ChangePasswordPayload) => settingsApi.changePassword(payload),
  });

  const updateOrgMutation = useMutation({
    mutationFn: (payload: UpdateOrganizationPayload) => settingsApi.updateOrg(payload),
    onSuccess: async (data) => {
      queryClient.setQueryData(['settings', 'org', orgId], data);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['settings', 'org', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['audit', orgId] }),
        queryClient.invalidateQueries({ queryKey: ['dashboard'] }),
        reloadProfile(),
      ]);
    },
  });

  return {
    updateProfileMutation,
    changePasswordMutation,
    updateOrgMutation,
  };
}
