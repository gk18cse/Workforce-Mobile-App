import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import {
  PushNotifications,
  type ActionPerformed,
  type PushNotificationSchema,
  type PushNotificationsPlugin,
  type RegistrationError,
  type Token,
} from '@capacitor/push-notifications';
import { useSyncExternalStore } from 'react';
import { notificationsApi } from '../features/notifications/notificationsApi';
import type { UserRole } from '../types/auth';

interface FirebaseStatusPlugin {
  isConfigured(): Promise<{ configured: boolean }>;
}

const FirebaseStatus = registerPlugin<FirebaseStatusPlugin>('FirebaseStatus');

export type PushRegistrationState =
  | 'web-unsupported'
  | 'idle'
  | 'registering'
  | 'registered'
  | 'permission-denied'
  | 'unconfigured-or-failed';

export interface PushRegistrationSnapshot {
  state: PushRegistrationState;
  isNativeAndroid: boolean;
  hasRegisteredToken: boolean;
  lastUpdatedAt: string | null;
  detailMessage: string;
}

export interface ForegroundNotificationPayload {
  title: string;
  body: string;
  entityType: string | null;
  entityId: string | null;
}

export interface PushNotificationLifecycleCallbacks {
  role?: UserRole;
  onForegroundNotification?: (payload: ForegroundNotificationPayload) => void;
  onNavigate?: (path: string) => void;
}

export interface PushPluginDeps {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  pushPlugin?: Pick<
    PushNotificationsPlugin,
    | 'checkPermissions'
    | 'requestPermissions'
    | 'register'
    | 'unregister'
    | 'createChannel'
    | 'addListener'
  >;
  registerBackendToken?: (token: string) => Promise<unknown>;
  unregisterBackendToken?: (token: string) => Promise<unknown>;
  isFirebaseReady?: () => Promise<boolean>;
}

const DEFAULT_CHANNEL_ID = 'workforce_alerts';

function isNativeAndroidRuntime(deps: Pick<PushPluginDeps, 'isNativePlatform' | 'getPlatform'> = {}): boolean {
  const isNative = (deps.isNativePlatform ?? (() => Capacitor.isNativePlatform()))();
  const platform = (deps.getPlatform ?? (() => Capacitor.getPlatform()))();
  return isNative && platform === 'android';
}

function buildInitialSnapshot(): PushRegistrationSnapshot {
  const nativeAndroid = isNativeAndroidRuntime();
  if (!nativeAndroid) {
    return {
      state: 'web-unsupported',
      isNativeAndroid: false,
      hasRegisteredToken: false,
      lastUpdatedAt: null,
      detailMessage:
        'Running in a web browser. Native Android FCM registration runs only inside the Capacitor Android app.',
    };
  }
  return {
    state: 'idle',
    isNativeAndroid: true,
    hasRegisteredToken: false,
    lastUpdatedAt: null,
    detailMessage: 'Android device push registration has not run yet for this session.',
  };
}

let snapshot: PushRegistrationSnapshot = buildInitialSnapshot();
// Kept strictly private in memory — never serialized to Web Storage, UI, or logs.
let activeNativePushToken: string | null = null;
let listenerHandles: PluginListenerHandle[] = [];
let activeCallbacks: PushNotificationLifecycleCallbacks = {};
let activeDeps: PushPluginDeps | undefined;
let hasRegisteredNativePush = false;
let registrationInFlight: Promise<PushRegistrationSnapshot> | null = null;
const snapshotListeners = new Set<() => void>();

async function checkFirebaseNativeReady(deps: PushPluginDeps): Promise<boolean> {
  if (deps.isFirebaseReady) {
    return deps.isFirebaseReady();
  }
  if (deps.pushPlugin) {
    return true;
  }
  try {
    const res = await FirebaseStatus.isConfigured();
    return Boolean(res?.configured);
  } catch {
    return false;
  }
}

function updateSnapshot(next: PushRegistrationSnapshot): PushRegistrationSnapshot {
  snapshot = next;
  for (const listener of snapshotListeners) {
    listener();
  }
  return snapshot;
}

export function getPushRegistrationSnapshot(): PushRegistrationSnapshot {
  return snapshot;
}

export function subscribePushRegistration(listener: () => void): () => void {
  snapshotListeners.add(listener);
  return () => {
    snapshotListeners.delete(listener);
  };
}

export function usePushRegistrationStatus(): PushRegistrationSnapshot {
  return useSyncExternalStore(
    subscribePushRegistration,
    getPushRegistrationSnapshot,
    getPushRegistrationSnapshot
  );
}

/**
 * Exposes the active native FCM token strictly to AuthProvider.signOut()
 * so POST /auth/logout revokes it alongside the refresh token.
 */
export function getActivePushTokenForLogout(): string | null {
  return activeNativePushToken;
}

export function resolvePushNotificationTargetPath(
  data: Record<string, unknown> | undefined,
  role?: UserRole
): string {
  const rawEntityType =
    typeof data?.entityType === 'string' ? data.entityType.trim().toLowerCase() : '';

  if (rawEntityType === 'task' || rawEntityType === 'attachment' || rawEntityType === 'taskattachment') {
    return '/tasks';
  }
  if (rawEntityType === 'issue') {
    return '/issues';
  }
  if (rawEntityType === 'project') {
    return '/projects';
  }
  if (rawEntityType === 'approval') {
    return role === 'ADMIN' || role === 'MANAGER' ? '/approvals' : '/tasks';
  }
  if (rawEntityType === 'attendance') {
    return '/attendance';
  }
  return '/notifications';
}

async function detachPushListeners(): Promise<void> {
  const current = listenerHandles;
  listenerHandles = [];
  await Promise.all(current.map((h) => h.remove().catch(() => undefined)));
}

export function updatePushNotificationCallbacks(
  callbacks: PushNotificationLifecycleCallbacks
): void {
  activeCallbacks = {
    ...activeCallbacks,
    ...callbacks,
  };
}

export async function registerAndroidPushNotifications(
  callbacks: PushNotificationLifecycleCallbacks = {},
  deps: PushPluginDeps = activeDeps ?? {}
): Promise<PushRegistrationSnapshot> {
  activeCallbacks = { ...activeCallbacks, ...callbacks };
  activeDeps = deps;

  if (!isNativeAndroidRuntime(deps)) {
    return updateSnapshot({
      state: 'web-unsupported',
      isNativeAndroid: false,
      hasRegisteredToken: false,
      lastUpdatedAt: null,
      detailMessage:
        'Running in a web browser. Native Android FCM registration runs only inside the Capacitor Android app.',
    });
  }

  if (registrationInFlight) {
    return registrationInFlight;
  }

  const run = async (): Promise<PushRegistrationSnapshot> => {
    const pushPlugin = deps.pushPlugin ?? PushNotifications;
    const registerBackendToken =
      deps.registerBackendToken ??
      ((token: string) => notificationsApi.registerPushToken({ platform: 'ANDROID', token }));

    updateSnapshot({
      state: 'registering',
      isNativeAndroid: true,
      hasRegisteredToken: Boolean(activeNativePushToken),
      lastUpdatedAt: snapshot.lastUpdatedAt,
      detailMessage: 'Checking Android notification permission and device registration...',
    });

    await detachPushListeners();

    await pushPlugin
      .createChannel({
        id: DEFAULT_CHANNEL_ID,
        name: 'Workforce Alerts',
        description: 'Task assignments, approvals, and issue updates',
        importance: 4,
      })
      .catch(() => undefined);

    const regHandle = await pushPlugin.addListener('registration', (tokenObj: Token) => {
      const fcmToken = tokenObj?.value?.trim();
      if (!fcmToken || fcmToken.length < 10) {
        activeNativePushToken = null;
        updateSnapshot({
          state: 'unconfigured-or-failed',
          isNativeAndroid: true,
          hasRegisteredToken: false,
          lastUpdatedAt: new Date().toISOString(),
          detailMessage: 'Received an empty or invalid native push registration token.',
        });
        return;
      }

      void registerBackendToken(fcmToken)
        .then(() => {
          activeNativePushToken = fcmToken;
          updateSnapshot({
            state: 'registered',
            isNativeAndroid: true,
            hasRegisteredToken: true,
            lastUpdatedAt: new Date().toISOString(),
            detailMessage:
              'Android device registered with backend. End-to-end FCM delivery also requires valid Firebase server credentials.',
          });
        })
        .catch(() => {
          activeNativePushToken = null;
          updateSnapshot({
            state: 'unconfigured-or-failed',
            isNativeAndroid: true,
            hasRegisteredToken: false,
            lastUpdatedAt: new Date().toISOString(),
            detailMessage:
              'Device obtained a token but backend push registration failed. Try again or sign in again.',
          });
        });
    });

    const errHandle = await pushPlugin.addListener('registrationError', (_err: RegistrationError) => {
      activeNativePushToken = null;
      updateSnapshot({
        state: 'unconfigured-or-failed',
        isNativeAndroid: true,
        hasRegisteredToken: false,
        lastUpdatedAt: new Date().toISOString(),
        detailMessage:
          'Native FCM registration unavailable (Firebase Android configuration missing or Play Services unavailable).',
      });
    });

    const fgHandle = await pushPlugin.addListener(
      'pushNotificationReceived',
      (notification: PushNotificationSchema) => {
        const data = (notification.data ?? {}) as Record<string, unknown>;
        activeCallbacks.onForegroundNotification?.({
          title: notification.title ?? 'WorkFlow Pro Update',
          body: notification.body ?? '',
          entityType: typeof data.entityType === 'string' ? data.entityType : null,
          entityId: typeof data.entityId === 'string' ? data.entityId : null,
        });
      }
    );

    const tapHandle = await pushPlugin.addListener(
      'pushNotificationActionPerformed',
      (action: ActionPerformed) => {
        const data = (action.notification?.data ?? {}) as Record<string, unknown>;
        const targetPath = resolvePushNotificationTargetPath(data, activeCallbacks.role);
        activeCallbacks.onNavigate?.(targetPath);
      }
    );

    listenerHandles = [regHandle, errHandle, fgHandle, tapHandle];

    let permStatus = await pushPlugin.checkPermissions();
    if (permStatus.receive === 'prompt' || permStatus.receive === 'prompt-with-rationale') {
      permStatus = await pushPlugin.requestPermissions();
    }

    if (permStatus.receive !== 'granted') {
      activeNativePushToken = null;
      await detachPushListeners();
      return updateSnapshot({
        state: 'permission-denied',
        isNativeAndroid: true,
        hasRegisteredToken: false,
        lastUpdatedAt: new Date().toISOString(),
        detailMessage: 'Android notification permission was denied. Enable notifications in app settings to register.',
      });
    }

    const firebaseReady = await checkFirebaseNativeReady(deps);
    if (!firebaseReady) {
      activeNativePushToken = null;
      hasRegisteredNativePush = false;
      await detachPushListeners();
      return updateSnapshot({
        state: 'unconfigured-or-failed',
        isNativeAndroid: true,
        hasRegisteredToken: false,
        lastUpdatedAt: new Date().toISOString(),
        detailMessage:
          'Android notification permission granted, but Firebase configuration (google-services.json) is missing; native FCM delivery is pending.',
      });
    }

    try {
      hasRegisteredNativePush = true;
      await pushPlugin.register();
    } catch {
      activeNativePushToken = null;
      hasRegisteredNativePush = false;
      return updateSnapshot({
        state: 'unconfigured-or-failed',
        isNativeAndroid: true,
        hasRegisteredToken: false,
        lastUpdatedAt: new Date().toISOString(),
        detailMessage:
          'Native FCM registration unavailable (Firebase Android configuration missing or failed to initialize).',
      });
    }

    return snapshot;
  };

  registrationInFlight = run().finally(() => {
    registrationInFlight = null;
  });
  return registrationInFlight;
}

export async function unregisterAndroidPushNotifications(
  options: { skipBackendDelete?: boolean } = {},
  deps: PushPluginDeps = activeDeps ?? {}
): Promise<void> {
  const tokenToRemove = activeNativePushToken;
  const shouldUnregisterNative = Boolean(tokenToRemove || hasRegisteredNativePush);
  activeNativePushToken = null;
  hasRegisteredNativePush = false;

  if (!options.skipBackendDelete && tokenToRemove) {
    const unregisterBackendToken =
      deps.unregisterBackendToken ?? ((t: string) => notificationsApi.unregisterPushToken(t));
    await unregisterBackendToken(tokenToRemove).catch(() => undefined);
  }

  if (isNativeAndroidRuntime(deps) && shouldUnregisterNative && (await checkFirebaseNativeReady(deps))) {
    const pushPlugin = deps.pushPlugin ?? PushNotifications;
    await pushPlugin.unregister().catch(() => undefined);
  }

  await detachPushListeners();

  if (isNativeAndroidRuntime(deps)) {
    updateSnapshot({
      state: 'idle',
      isNativeAndroid: true,
      hasRegisteredToken: false,
      lastUpdatedAt: new Date().toISOString(),
      detailMessage: 'Android device push registration cleared for signed-out session.',
    });
  } else {
    updateSnapshot(buildInitialSnapshot());
  }
}

export async function _resetPushNotificationsForTests(): Promise<void> {
  activeNativePushToken = null;
  hasRegisteredNativePush = false;
  activeCallbacks = {};
  activeDeps = undefined;
  registrationInFlight = null;
  await detachPushListeners();
  updateSnapshot(buildInitialSnapshot());
}
