import { apiClient } from '../../lib/apiClient';
import type {
  AcceptInvitePayload,
  AcceptInviteResponse,
  AuthTokenResponse,
  ForgotPasswordPayload,
  LoginPayload,
  MeResponse,
  MessageResponse,
  RegisterOrgPayload,
  RegisterOrgResponse,
  ResetPasswordPayload,
} from '../../types/auth';

export function getClientDeviceInfo(): string {
  if (typeof navigator === 'undefined') {
    return 'Web Client';
  }
  const platform = navigator.platform || 'Web';
  return `Web (${platform})`.slice(0, 120);
}

export const authApi = {
  login(payload: LoginPayload): Promise<AuthTokenResponse> {
    return apiClient.post<AuthTokenResponse>(
      '/auth/login',
      {
        ...payload,
        deviceInfo: payload.deviceInfo ?? getClientDeviceInfo(),
      },
      { requiresAuth: false }
    );
  },

  registerOrg(payload: RegisterOrgPayload): Promise<RegisterOrgResponse> {
    return apiClient.post<RegisterOrgResponse>(
      '/auth/register-org',
      {
        ...payload,
        deviceInfo: payload.deviceInfo ?? getClientDeviceInfo(),
      },
      { requiresAuth: false }
    );
  },

  acceptInvite(payload: AcceptInvitePayload): Promise<AcceptInviteResponse> {
    return apiClient.post<AcceptInviteResponse>(
      '/auth/accept-invite',
      {
        ...payload,
        deviceInfo: payload.deviceInfo ?? getClientDeviceInfo(),
      },
      { requiresAuth: false }
    );
  },

  forgotPassword(payload: ForgotPasswordPayload): Promise<MessageResponse> {
    return apiClient.post<MessageResponse>('/auth/forgot-password', payload, {
      requiresAuth: false,
    });
  },

  resetPassword(payload: ResetPasswordPayload): Promise<MessageResponse> {
    return apiClient.post<MessageResponse>('/auth/reset-password', payload, {
      requiresAuth: false,
    });
  },

  logout(refreshToken: string, pushToken?: string): Promise<MessageResponse> {
    return apiClient.post<MessageResponse>(
      '/auth/logout',
      {
        refreshToken,
        ...(pushToken ? { pushToken } : {}),
      },
      { requiresAuth: false }
    );
  },

  fetchCurrentUser(): Promise<MeResponse> {
    return apiClient.get<MeResponse>('/auth/me');
  },
};
