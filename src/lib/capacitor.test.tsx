import type { BackButtonListenerEvent } from '@capacitor/app';
import type { PluginListenerHandle } from '@capacitor/core';
import { Style } from '@capacitor/status-bar';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import {
  _resetMobilePlatformForTests,
  initializeMobilePlatform,
  syncNativeStatusBar,
} from './capacitor';
import { createAppQueryClient } from './queryClient';
import {
  createAndroidKeystoreAdapter,
  sessionTokenStore,
  WebSessionStorageAdapter,
  type NativeKeystorePlugin,
} from './secureStorage';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeFakeKeystorePlugin(initial: Record<string, string> = {}): {
  plugin: NativeKeystorePlugin;
  backingMap: Map<string, string>;
} {
  const backingMap = new Map<string, string>(Object.entries(initial));
  const plugin: NativeKeystorePlugin = {
    async get({ key }) {
      if (!backingMap.has(key)) {
        throw new Error('Item with given key does not exist');
      }
      return { value: backingMap.get(key) ?? null };
    },
    async set({ key, value }) {
      backingMap.set(key, value);
      return { value: true };
    },
    async remove({ key }) {
      if (!backingMap.has(key)) {
        throw new Error('Item with given key does not exist');
      }
      backingMap.delete(key);
      return { value: true };
    },
    async getPlatform() {
      return { value: 'android' };
    },
  };
  return { plugin, backingMap };
}

describe('Phase 10 Step 2 — Android Keystore & Native Runtime Initialization', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    window.sessionStorage.clear();
    sessionTokenStore.setAdapter(new WebSessionStorageAdapter());
    await sessionTokenStore.clear();
    await _resetMobilePlatformForTests();
  });

  afterEach(async () => {
    await _resetMobilePlatformForTests();
    sessionTokenStore.setAdapter(new WebSessionStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('handles capacitor-secure-storage-plugin missing-key errors gracefully while propagating unexpected failures', async () => {
    const { plugin } = makeFakeKeystorePlugin();
    const adapter = createAndroidKeystoreAdapter(plugin);

    expect(adapter.kind).toBe('android-keystore');
    await expect(adapter.getItem('workforce.auth.refreshToken')).resolves.toBeNull();
    await expect(adapter.removeItem('workforce.auth.refreshToken')).resolves.toBeUndefined();

    await adapter.setItem('workforce.auth.refreshToken', 'opaque-refresh-1234567890');
    await expect(adapter.getItem('workforce.auth.refreshToken')).resolves.toBe(
      'opaque-refresh-1234567890'
    );
    await expect(adapter.removeItem('workforce.auth.refreshToken')).resolves.toBeUndefined();
    await expect(adapter.getItem('workforce.auth.refreshToken')).resolves.toBeNull();

    const brokenAdapter = createAndroidKeystoreAdapter({
      async get() {
        throw new Error('KeyStore hardware lock error');
      },
      async set() {
        return { value: true };
      },
      async remove() {
        return { value: true };
      },
    });
    await expect(brokenAdapter.getItem('workforce.auth.refreshToken')).rejects.toThrow(
      /KeyStore hardware lock error/
    );
  });

  it('awaits Android Keystore initialization before AuthProvider bootstraps and keeps access JWT memory-only', async () => {
    const { plugin, backingMap } = makeFakeKeystorePlugin({
      'workforce.auth.refreshToken': 'keystore-refresh-token-1234567890',
    });

    let resolveGetPlatform!: (v: { value: string }) => void;
    const delayedKeystorePlugin: NativeKeystorePlugin = {
      ...plugin,
      getPlatform: () =>
        new Promise((resolve) => {
          resolveGetPlatform = resolve;
        }),
    };

    const mockUser = {
      id: '11111111-1111-1111-1111-111111111111',
      organizationId: '22222222-2222-2222-2222-222222222222',
      departmentId: null,
      email: 'priya@workforce.test',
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

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.endsWith('/auth/refresh')) {
          return jsonResponse(200, {
            status: 'success',
            data: {
              user: mockUser,
              accessToken: 'memory-only-access-jwt',
              refreshToken: 'rotated-keystore-refresh-token-1234567890',
            },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, {
            status: 'success',
            data: { user: mockUser },
          });
        }
        if (url.includes('/analytics/dashboard')) {
          return jsonResponse(200, {
            status: 'success',
            data: {
              role: 'EMPLOYEE',
              totalTasks: 0,
              overdueTasks: 0,
              tasksByStatus: {},
              tasksByPriority: {},
              openIssuesCount: 0,
              pendingApprovalsCount: 0,
              unreadNotifications: 0,
              totalProjectsCount: 0,
              myAttendanceToday: { minutesLogged: 0, isCheckedIn: false },
            },
          });
        }
        if (url.includes('/attendance/today')) {
          return jsonResponse(200, {
            status: 'success',
            data: {
              localDate: '2026-12-19',
              timezone: 'Asia/Kolkata',
              isCheckedIn: false,
              activeSession: null,
              sessions: [],
              totalMinutesToday: 0,
            },
          });
        }
        return jsonResponse(200, {
          status: 'success',
          data: {
            items: [],
            unreadCount: 0,
            pagination: { page: 1, limit: 8, total: 0, totalPages: 1 },
          },
        });
      });

    const statusBar = {
      setStyle: vi.fn(async () => undefined),
      setBackgroundColor: vi.fn(async () => undefined),
      setOverlaysWebView: vi.fn(async () => undefined),
    };
    const appPlugin = {
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
      minimizeApp: vi.fn(async () => undefined),
      exitApp: vi.fn(async () => undefined),
    };

    // Start platform initialization with an unresolved async Keystore readiness check.
    const initPromise = initializeMobilePlatform({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      keystorePlugin: delayedKeystorePlugin,
      statusBar,
      appPlugin,
      getInitialTheme: () => 'light',
    });

    // Mount AuthProvider immediately BEFORE initPromise finishes to verify zero race condition.
    const queryClient = createAppQueryClient();
    render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>
    );

    // No /auth/refresh or /auth/me call may run until Android Keystore initialization resolves.
    await new Promise((r) => setTimeout(r, 25));
    expect(fetchSpy).not.toHaveBeenCalled();

    // Resolve Keystore readiness now.
    resolveGetPlatform({ value: 'android' });
    const initResult = await initPromise;
    expect(initResult).toEqual({
      isNative: true,
      platform: 'android',
      storageKind: 'android-keystore',
    });

    await waitFor(() => {
      expect(screen.getAllByText(/Northstar Ops/i).length).toBeGreaterThan(0);
    });

    // Access token remains strictly in JS memory, and rotated refresh token persisted to Keystore.
    expect(sessionTokenStore.getAccessToken()).toBe('memory-only-access-jwt');
    expect(backingMap.get('workforce.auth.refreshToken')).toBe(
      'rotated-keystore-refresh-token-1234567890'
    );
    expect(window.sessionStorage.getItem('workforce.auth.refreshToken')).toBeNull();
    expect(window.localStorage.getItem('workforce.auth.refreshToken')).toBeNull();
  });

  it('keeps web browser behavior unchanged when not running on a native Capacitor platform', async () => {
    const statusBar = {
      setStyle: vi.fn(async () => undefined),
      setBackgroundColor: vi.fn(async () => undefined),
      setOverlaysWebView: vi.fn(async () => undefined),
    };
    const appPlugin = {
      addListener: vi.fn(async () => ({ remove: vi.fn(async () => undefined) })),
      minimizeApp: vi.fn(async () => undefined),
      exitApp: vi.fn(async () => undefined),
    };

    const result = await initializeMobilePlatform({
      isNativePlatform: () => false,
      getPlatform: () => 'web',
      statusBar,
      appPlugin,
    });

    expect(result).toEqual({
      isNative: false,
      platform: 'web',
      storageKind: 'web-session',
    });
    expect(statusBar.setOverlaysWebView).not.toHaveBeenCalled();
    expect(statusBar.setStyle).not.toHaveBeenCalled();
    expect(appPlugin.addListener).not.toHaveBeenCalled();
  });

  it('initializes native status bar styling and handles Android hardware back button navigation vs root minimize', async () => {
    const { plugin } = makeFakeKeystorePlugin();
    let registeredBackHandler: ((event: BackButtonListenerEvent) => void) | null = null;
    const handle: PluginListenerHandle = {
      remove: vi.fn(async () => undefined),
    };
    const navigateBack = vi.fn();
    let currentPathname = '/tasks';

    const statusBar = {
      setStyle: vi.fn(async () => undefined),
      setBackgroundColor: vi.fn(async () => undefined),
      setOverlaysWebView: vi.fn(async () => undefined),
    };
    const appPlugin = {
      addListener: vi.fn(async (_eventName: 'backButton', fn: (e: BackButtonListenerEvent) => void) => {
        registeredBackHandler = fn;
        return handle;
      }),
      minimizeApp: vi.fn(async () => undefined),
      exitApp: vi.fn(async () => undefined),
    };

    await initializeMobilePlatform({
      isNativePlatform: () => true,
      getPlatform: () => 'android',
      keystorePlugin: plugin,
      statusBar,
      appPlugin,
      navigateBack,
      getPathname: () => currentPathname,
      getInitialTheme: () => 'light',
    });

    expect(statusBar.setOverlaysWebView).toHaveBeenCalledWith({ overlay: false });
    expect(statusBar.setStyle).toHaveBeenCalledWith({ style: Style.Light });
    expect(statusBar.setBackgroundColor).toHaveBeenCalledWith({ color: '#F4EFE5' });

    await syncNativeStatusBar('dark');
    expect(statusBar.setStyle).toHaveBeenCalledWith({ style: Style.Dark });
    expect(statusBar.setBackgroundColor).toHaveBeenCalledWith({ color: '#181D1D' });

    expect(registeredBackHandler).not.toBeNull();
    // Sub-route with history navigates back
    registeredBackHandler!({ canGoBack: true });
    expect(navigateBack).toHaveBeenCalledTimes(1);
    expect(appPlugin.minimizeApp).not.toHaveBeenCalled();

    // Root route minimizes app instead of leaving unexpectedly
    currentPathname = '/dashboard';
    registeredBackHandler!({ canGoBack: true });
    expect(appPlugin.minimizeApp).toHaveBeenCalledTimes(1);
  });
});
