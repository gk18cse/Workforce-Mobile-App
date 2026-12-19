import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, apiClient } from '../../lib/apiClient';
import { ensureMobilePlatformInitialized } from '../../lib/capacitor';
import {
  getActivePushTokenForLogout,
  unregisterAndroidPushNotifications,
} from '../../lib/pushNotifications';
import { sessionTokenStore } from '../../lib/secureStorage';
import type {
  AcceptInvitePayload,
  AuthTokenResponse,
  AuthUser,
  LoginPayload,
  RegisterOrgPayload,
} from '../../types/auth';
import { authApi } from './authApi';
import { AuthContext, type AuthContextValue, type AuthStatus } from './authContext';

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<AuthUser | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const clearLocalSession = useCallback(
    async (notice?: string | null) => {
      await sessionTokenStore.clear();
      queryClient.clear();
      setUser(null);
      setStatus('unauthenticated');
      if (notice !== undefined) {
        setSessionNotice(notice);
      }
    },
    [queryClient]
  );

  const establishAuthenticatedSession = useCallback(
    async (tokens: { accessToken: string; refreshToken: string }): Promise<AuthUser> => {
      await sessionTokenStore.setTokens(tokens);
      try {
        const me = await authApi.fetchCurrentUser();
        setUser(me.user);
        setStatus('authenticated');
        setSessionNotice(null);
        return me.user;
      } catch (error) {
        await clearLocalSession(null);
        throw error;
      }
    },
    [clearLocalSession]
  );

  useEffect(() => {
    const unsubscribeRefreshed = apiClient.onSessionRefreshed((refreshed: AuthTokenResponse) => {
      setUser((prev) =>
        prev
          ? {
              ...refreshed.user,
              organization: refreshed.user.organization ?? prev.organization,
              department: refreshed.user.department ?? prev.department,
            }
          : refreshed.user
      );
    });

    const unsubscribeExpired = apiClient.onSessionExpired((reason: string) => {
      void unregisterAndroidPushNotifications({ skipBackendDelete: true });
      queryClient.clear();
      setUser(null);
      setStatus('unauthenticated');
      setSessionNotice(reason);
    });

    return () => {
      unsubscribeRefreshed();
      unsubscribeExpired();
    };
  }, [queryClient]);

  useEffect(() => {
    let active = true;

    async function bootstrapSession() {
      await ensureMobilePlatformInitialized().catch(() => undefined);
      const existingAccessToken = sessionTokenStore.getAccessToken();
      const existingRefreshToken = await sessionTokenStore.getRefreshToken();

      if (!existingAccessToken && !existingRefreshToken) {
        if (active) {
          setUser(null);
          setStatus('unauthenticated');
        }
        return;
      }

      try {
        if (!existingAccessToken && existingRefreshToken) {
          await apiClient.refreshSession();
        }
        const me = await authApi.fetchCurrentUser();
        if (active) {
          setUser(me.user);
          setStatus('authenticated');
        }
      } catch (error) {
        if (active) {
          const message =
            error instanceof ApiError && error.statusCode === 401
              ? 'Your previous session expired. Please sign in again.'
              : error instanceof ApiError
                ? error.message
                : 'Unable to verify your session. Please sign in again.';
          await clearLocalSession(message);
        }
      }
    }

    void bootstrapSession();
    return () => {
      active = false;
    };
  }, [clearLocalSession]);

  const signIn = useCallback(
    async (payload: LoginPayload): Promise<AuthUser> => {
      const authResult = await authApi.login(payload);
      return establishAuthenticatedSession({
        accessToken: authResult.accessToken,
        refreshToken: authResult.refreshToken,
      });
    },
    [establishAuthenticatedSession]
  );

  const registerOrganization = useCallback(
    async (payload: RegisterOrgPayload): Promise<AuthUser> => {
      const authResult = await authApi.registerOrg(payload);
      return establishAuthenticatedSession({
        accessToken: authResult.accessToken,
        refreshToken: authResult.refreshToken,
      });
    },
    [establishAuthenticatedSession]
  );

  const acceptInvitation = useCallback(
    async (payload: AcceptInvitePayload): Promise<AuthUser> => {
      const authResult = await authApi.acceptInvite(payload);
      return establishAuthenticatedSession({
        accessToken: authResult.accessToken,
        refreshToken: authResult.refreshToken,
      });
    },
    [establishAuthenticatedSession]
  );

  const reloadProfile = useCallback(async (): Promise<AuthUser> => {
    const me = await authApi.fetchCurrentUser();
    setUser(me.user);
    setStatus('authenticated');
    return me.user;
  }, []);

  const signOut = useCallback(async (): Promise<void> => {
    const refreshToken = await sessionTokenStore.getRefreshToken();
    const pushToken = getActivePushTokenForLogout();
    let backendHandledPush = false;
    try {
      if (refreshToken) {
        await authApi.logout(refreshToken, pushToken ?? undefined);
        backendHandledPush = true;
      }
    } catch {
      // Clear client session state even if logout request fails due to expired token or network drop.
    } finally {
      await unregisterAndroidPushNotifications({
        skipBackendDelete: backendHandledPush || !pushToken,
      }).catch(() => undefined);
      await clearLocalSession(null);
    }
  }, [clearLocalSession]);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      sessionNotice,
      clearSessionNotice,
      signIn,
      registerOrganization,
      acceptInvitation,
      reloadProfile,
      signOut,
    }),
    [
      status,
      user,
      sessionNotice,
      clearSessionNotice,
      signIn,
      registerOrganization,
      acceptInvitation,
      reloadProfile,
      signOut,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
