import { apiClient } from '../../lib/apiClient';
import type { OrganizationSettings, SettingsProfile } from '../../types/workforce';

export interface UpdateProfilePayload {
  firstName?: string;
  lastName?: string;
  timezone?: string;
  avatarUrl?: string | null;
  preferences?: {
    emailNotifications?: boolean;
    pushNotifications?: boolean;
    theme?: 'system' | 'light' | 'dark';
  };
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}

export interface UpdateOrganizationPayload {
  name?: string;
  timezone?: string;
  logoUrl?: string | null;
}

export const settingsApi = {
  getProfile(): Promise<{ profile: SettingsProfile }> {
    return apiClient.get<{ profile: SettingsProfile }>('/settings/profile');
  },

  updateProfile(payload: UpdateProfilePayload): Promise<{ profile: SettingsProfile }> {
    return apiClient.put<{ profile: SettingsProfile }>('/settings/profile', payload);
  },

  changePassword(payload: ChangePasswordPayload): Promise<{ message: string }> {
    return apiClient.put<{ message: string }>('/settings/password', payload);
  },

  getOrg(): Promise<{ organization: OrganizationSettings }> {
    return apiClient.get<{ organization: OrganizationSettings }>('/settings/org');
  },

  updateOrg(payload: UpdateOrganizationPayload): Promise<{ organization: OrganizationSettings }> {
    return apiClient.put<{ organization: OrganizationSettings }>('/settings/org', payload);
  },
};
