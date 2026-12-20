import type { PluginListenerHandle } from '@capacitor/core';
import type {
  ActionPerformed,
  PushNotificationSchema,
  RegistrationError,
  Token,
} from '@capacitor/push-notifications';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import { useAuth } from '../features/auth/useAuth';
import { createAppQueryClient } from './queryClient';
import {
  _resetPushNotificationsForTests,
  getActivePushTokenForLogout,
  getPushRegistrationSnapshot,
  registerAndroidPushNotifications,
  resolvePushNotificationTargetPath,
  unregisterAndroidPushNotifications,
  type PushPluginDeps,
} from './pushNotifications';
import { MemoryStorageAdapter, sessionTokenStore } from './secureStorage';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFakePushPlugin(options: {
  initialPermission?: 'granted' | 'prompt' | 'denied';
  requestedPermission?: 'granted' | 'denied';
  tokenOnRegister?: string;
  errorOnRegister?: string;
  throwOnRegister?: boolean;
} = {}) {
  const listeners = new Map<string, Array<(payload: unknown) => void>>();

  const plugin: NonNullable<PushPluginDeps['pushPlugin']> = {
    async checkPermissions() {
      return { receive: options.initialPermission ?? 'prompt' };
    },
    async requestPermissions() {
      return { receive: options.requestedPermission ?? 'granted' };
    },
    async createChannel() {
      return undefined;
    },
    addListener: (async (eventName: string, fn: (payload: never) => void): Promise<PluginListenerHandle> => {
      const handler = fn as unknown as (payload: unknown) => void;
      const list = listeners.get(eventName) ?? [];
      list.push(handler);
      listeners.set(eventName, list);
      return {
        remove: async () => {
          const cur = listeners.get(eventName) ?? [];
          listeners.set(
            eventName,
            cur.filter((item) => item !== handler)
          );
        },
      };
    }) as NonNullable<PushPluginDeps['pushPlugin']>['addListener'],
    async register() {
      if (options.throwOnRegister) {
        throw new Error('Default FirebaseApp is not initialized in this process');
      }
      if (options.errorOnRegister) {
        for (const fn of listeners.get('registrationError') ?? []) {
          fn({ error: options.errorOnRegister } satisfies RegistrationError);
        }
        return;
      }
      if (options.tokenOnRegister) {
        for (const fn of listeners.get('registration') ?? []) {
          fn({ value: options.tokenOnRegister } satisfies Token);
        }
      }
    },
    async unregister() {
      return undefined;
    },
  };

  const emitForeground = (notification: PushNotificationSchema) => {
    for (const fn of listeners.get('pushNotificationReceived') ?? []) {
      fn(notification);
    }
  };

  const emitAction = (action: ActionPerformed) => {
    for (const fn of listeners.get('pushNotificationActionPerformed') ?? []) {
      fn(action);
    }
  };

  return { plugin, emitForeground, emitAction };
}

function LogoutTriggerButton() {
  const { signOut, user } = useAuth();
  if (!user) return <span>Logged Out</span>;
  return (
    <button type="button" onClick={() => void signOut()}>
      Trigger Sign Out
    </button>
  );
}

describe('Phase 10 Step 3 — Native FCM Push Registration & Auth Session Lifecycle', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
    await _resetPushNotificationsForTests();
  });

  afterEach(async () => {
    await _resetPushNotificationsForTests();
  });

  it('preserves web browser behavior without invoking native push registration APIs', async () => {
    const { plugin } = makeFakePushPlugin({ tokenOnRegister: 'should-not-register' });
    const registerSpy = vi.spyOn(plugin, 'register');
    const checkSpy = vi.spyOn(plugin, 'checkPermissions');

    const result = await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => false,
        getPlatform: () => 'web',
        pushPlugin: plugin,
      }
    );

    expect(result.state).toBe('web-unsupported');
    expect(result.isNativeAndroid).toBe(false);
    expect(result.hasRegisteredToken).toBe(false);
    expect(checkSpy).not.toHaveBeenCalled();
    expect(registerSpy).not.toHaveBeenCalled();
  });

  it('registers Android FCM token with backend, updates Settings UI truthfully, and never exposes raw token', async () => {
    const secretFcmToken = 'fcm-live-device-token-secret-9876543210';
    const { plugin } = makeFakePushPlugin({
      initialPermission: 'prompt',
      requestedPermission: 'granted',
      tokenOnRegister: secretFcmToken,
    });
    const registerBackendToken = vi.fn(async () => undefined);

    await registerAndroidPushNotifications(
      { role: 'EMPLOYEE' },
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: plugin,
        registerBackendToken,
      }
    );

    await waitFor(() => {
      expect(registerBackendToken).toHaveBeenCalledWith(secretFcmToken);
      expect(getPushRegistrationSnapshot().state).toBe('registered');
    });
    expect(getActivePushTokenForLogout()).toBe(secretFcmToken);

    const mockUser = {
      id: '11111111-1111-1111-1111-111111111111',
      organizationId: '22222222-2222-2222-2222-222222222222',
      departmentId: null,
      email: 'priya@northstar.test',
      firstName: 'Priya',
      lastName: 'Verma',
      avatarUrl: null,
      role: 'EMPLOYEE' as const,
      timezone: 'Asia/Kolkata',
      isActive: true,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
      organization: {
        id: '22222222-2222-2222-2222-222222222222',
        name: 'Northstar Ops',
        slug: 'northstar-ops',
        timezone: 'Asia/Kolkata',
        logoUrl: null,
      },
      department: null,
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, { status: 'success', data: { user: mockUser } });
      }
      if (url.endsWith('/settings/profile')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            profile: {
              ...mockUser,
              preference: {
                userId: mockUser.id,
                emailNotifications: true,
                pushNotifications: true,
                theme: 'light',
                updatedAt: '2026-12-19T00:00:00.000Z',
              },
            },
          },
        });
      }
      if (url.endsWith('/settings/org')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            organization: {
              ...mockUser.organization,
              createdAt: '2026-12-19T00:00:00.000Z',
              updatedAt: '2026-12-19T00:00:00.000Z',
            },
          },
        });
      }
      return jsonResponse(200, {
        status: 'success',
        data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 8, total: 0, totalPages: 1 } },
      });
    });

    await sessionTokenStore.setTokens({
      accessToken: 'access-token-settings',
      refreshToken: 'refresh-token-settings',
    });

    const queryClient = createAppQueryClient();
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={['/settings']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>
    );

    expect(
      await screen.findByText('Android FCM Registered', {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(
      screen.getByText(/End-to-end FCM delivery also requires valid Firebase server credentials/i)
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /unregister device/i })).toBeInTheDocument();
    // Raw FCM token must never be exposed in rendered UI
    expect(document.body.textContent ?? '').not.toContain(secretFcmToken);
  });

  it('handles notification permission denial and missing Firebase configuration without breaking session', async () => {
    // 1. Permission denied
    const denied = makeFakePushPlugin({
      initialPermission: 'prompt',
      requestedPermission: 'denied',
      tokenOnRegister: 'never-issued',
    });
    const deniedRegisterSpy = vi.spyOn(denied.plugin, 'register');
    const backendRegSpy = vi.fn(async () => undefined);

    const deniedSnap = await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: denied.plugin,
        registerBackendToken: backendRegSpy,
      }
    );
    expect(deniedSnap.state).toBe('permission-denied');
    expect(deniedRegisterSpy).not.toHaveBeenCalled();
    expect(backendRegSpy).not.toHaveBeenCalled();

    // 2. Missing Firebase config / registrationError event
    await _resetPushNotificationsForTests();
    const unconfigured = makeFakePushPlugin({
      initialPermission: 'granted',
      errorOnRegister: 'Default FirebaseApp is not initialized',
    });

    await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: unconfigured.plugin,
        registerBackendToken: backendRegSpy,
      }
    );
    expect(getPushRegistrationSnapshot().state).toBe('unconfigured-or-failed');
    expect(getActivePushTokenForLogout()).toBeNull();
    expect(backendRegSpy).not.toHaveBeenCalled();

    // 3. FirebaseStatus guard prevents native register/unregister crash when FirebaseApp is absent
    await _resetPushNotificationsForTests();
    const uninit = makeFakePushPlugin({ initialPermission: 'granted' });
    const uninitRegSpy = vi.spyOn(uninit.plugin, 'register');
    const uninitUnregSpy = vi.spyOn(uninit.plugin, 'unregister');

    const uninitSnap = await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: uninit.plugin,
        isFirebaseReady: async () => false,
        registerBackendToken: backendRegSpy,
      }
    );
    expect(uninitSnap.state).toBe('unconfigured-or-failed');
    expect(uninitSnap.detailMessage).toMatch(/google-services\.json/i);
    expect(uninitRegSpy).not.toHaveBeenCalled();

    await unregisterAndroidPushNotifications(
      { skipBackendDelete: true },
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: uninit.plugin,
        isFirebaseReady: async () => false,
      }
    );
    expect(uninitUnregSpy).not.toHaveBeenCalled();
  });

  it('handles foreground notification events and role-safe notification-tap navigation', async () => {
    const { plugin, emitForeground, emitAction } = makeFakePushPlugin({
      initialPermission: 'granted',
      tokenOnRegister: 'fcm-foreground-tap-token-123456',
    });
    const onForegroundNotification = vi.fn();
    const onNavigate = vi.fn();

    await registerAndroidPushNotifications(
      {
        role: 'EMPLOYEE',
        onForegroundNotification,
        onNavigate,
      },
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: plugin,
        registerBackendToken: vi.fn(async () => undefined),
      }
    );

    act(() => {
      emitForeground({
        id: 'msg-1',
        title: 'Task Assigned',
        body: 'Inspect Inverter #2',
        data: { entityType: 'Task', entityId: 't-99' },
      });
    });
    expect(onForegroundNotification).toHaveBeenCalledWith({
      title: 'Task Assigned',
      body: 'Inspect Inverter #2',
      entityType: 'Task',
      entityId: 't-99',
    });

    // EMPLOYEE tapping an Approval notification is routed safely to /tasks, whereas MANAGER goes to /approvals
    act(() => {
      emitAction({
        actionId: 'tap',
        notification: {
          id: 'msg-2',
          data: { entityType: 'Approval', entityId: 'a-1' },
        },
      });
    });
    expect(onNavigate).toHaveBeenCalledWith('/tasks');
    expect(resolvePushNotificationTargetPath({ entityType: 'Approval' }, 'MANAGER')).toBe('/approvals');
    expect(resolvePushNotificationTargetPath({ entityType: 'Issue' }, 'EMPLOYEE')).toBe('/issues');
  });

  it('unregisters push token on explicit unregister and sends pushToken during AuthProvider logout', async () => {
    const user = userEvent.setup();
    const secretFcmToken = 'fcm-logout-cleanup-token-1234567890';
    const { plugin } = makeFakePushPlugin({
      initialPermission: 'granted',
      tokenOnRegister: secretFcmToken,
    });
    const unregisterSpy = vi.spyOn(plugin, 'unregister');
    const unregisterBackendToken = vi.fn(async () => undefined);

    await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: plugin,
        registerBackendToken: vi.fn(async () => undefined),
        unregisterBackendToken,
      }
    );

    await waitFor(() => {
      expect(getActivePushTokenForLogout()).toBe(secretFcmToken);
    });

    // Explicit device unregister calls backend DELETE and clears memory token
    await unregisterAndroidPushNotifications();
    expect(unregisterBackendToken).toHaveBeenCalledWith(secretFcmToken);
    expect(unregisterSpy).toHaveBeenCalledTimes(1);
    expect(getActivePushTokenForLogout()).toBeNull();
    expect(getPushRegistrationSnapshot().state).toBe('idle');

    // Re-register and verify AuthProvider.signOut() includes pushToken in POST /auth/logout
    await registerAndroidPushNotifications(
      {},
      {
        isNativePlatform: () => true,
        getPlatform: () => 'android',
        pushPlugin: plugin,
        registerBackendToken: vi.fn(async () => undefined),
        unregisterBackendToken,
      }
    );
    await waitFor(() => {
      expect(getActivePushTokenForLogout()).toBe(secretFcmToken);
    });

    const mockUser = {
      id: '11111111-1111-1111-1111-111111111111',
      organizationId: '22222222-2222-2222-2222-222222222222',
      departmentId: null,
      email: 'priya@northstar.test',
      firstName: 'Priya',
      lastName: 'Verma',
      avatarUrl: null,
      role: 'ADMIN' as const,
      timezone: 'UTC',
      isActive: true,
      createdAt: '2026-12-19T00:00:00.000Z',
      updatedAt: '2026-12-19T00:00:00.000Z',
      organization: {
        id: '22222222-2222-2222-2222-222222222222',
        name: 'Northstar Ops',
        slug: 'northstar-ops',
        timezone: 'UTC',
        logoUrl: null,
      },
      department: null,
    };

    const logoutPayloads: Array<Record<string, unknown>> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, { status: 'success', data: { user: mockUser } });
      }
      if (url.endsWith('/auth/logout')) {
        logoutPayloads.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
        return jsonResponse(200, { status: 'success', data: { message: 'Logged out' } });
      }
      return jsonResponse(200, { status: 'success', data: {} });
    });

    await sessionTokenStore.setTokens({
      accessToken: 'access-token-logout',
      refreshToken: 'refresh-token-logout-1234567890',
    });

    render(
      <AppProviders queryClient={createAppQueryClient()}>
        <MemoryRouter>
          <LogoutTriggerButton />
        </MemoryRouter>
      </AppProviders>
    );

    const btn = await screen.findByRole('button', { name: /trigger sign out/i });
    await user.click(btn);

    await waitFor(() => {
      expect(screen.getByText('Logged Out')).toBeInTheDocument();
    });
    expect(logoutPayloads).toEqual([
      {
        refreshToken: 'refresh-token-logout-1234567890',
        pushToken: secretFcmToken,
      },
    ]);
    expect(getActivePushTokenForLogout()).toBeNull();
  });
});
