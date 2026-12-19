import { App as CapacitorApp, type BackButtonListenerEvent } from '@capacitor/app';
import { Capacitor, type PluginListenerHandle } from '@capacitor/core';
import { StatusBar, Style } from '@capacitor/status-bar';
import { SecureStoragePlugin } from 'capacitor-secure-storage-plugin';
import {
  createAndroidKeystoreAdapter,
  sessionTokenStore,
  type NativeKeystorePlugin,
  type SecureStorageAdapter,
} from './secureStorage';

export interface MobilePlatformInitResult {
  isNative: boolean;
  platform: string;
  storageKind: SecureStorageAdapter['kind'];
}

export interface MobilePlatformDependencies {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  keystorePlugin?: NativeKeystorePlugin;
  statusBar?: Pick<typeof StatusBar, 'setStyle' | 'setBackgroundColor' | 'setOverlaysWebView'>;
  appPlugin?: {
    addListener(
      eventName: 'backButton',
      listenerFunc: (event: BackButtonListenerEvent) => void
    ): Promise<PluginListenerHandle>;
    minimizeApp(): Promise<void>;
    exitApp(): Promise<void>;
  };
  navigateBack?: () => void;
  getPathname?: () => string;
  getInitialTheme?: () => 'light' | 'dark';
}

const ROOT_EXIT_PATHS = new Set(['/', '/dashboard', '/login']);

let inFlightInitPromise: Promise<MobilePlatformInitResult> | null = null;
let backButtonHandle: PluginListenerHandle | null = null;
let activeDeps: MobilePlatformDependencies | undefined;

function readInitialResolvedTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') {
    return 'light';
  }
  try {
    const stored = window.localStorage?.getItem('wf_theme');
    if (stored === 'dark') return 'dark';
    if (stored === 'light') return 'light';
    if (stored === 'system' && typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
  } catch {
    // Ignore storage read restrictions.
  }
  return 'light';
}

export async function syncNativeStatusBar(
  resolvedTheme: 'light' | 'dark',
  deps: Pick<MobilePlatformDependencies, 'isNativePlatform' | 'getPlatform' | 'statusBar'> = activeDeps ?? {}
): Promise<void> {
  const isNative = (deps.isNativePlatform ?? (() => Capacitor.isNativePlatform()))();
  if (!isNative) {
    return;
  }

  const statusBar = deps.statusBar ?? StatusBar;
  const platform = (deps.getPlatform ?? (() => Capacitor.getPlatform()))();

  try {
    await statusBar.setStyle({
      style: resolvedTheme === 'dark' ? Style.Dark : Style.Light,
    });
    if (platform === 'android') {
      await statusBar
        .setBackgroundColor({
          color: resolvedTheme === 'dark' ? '#181D1D' : '#F4EFE5',
        })
        .catch(() => undefined);
    }
  } catch {
    // StatusBar calls can throw in unsupported web/headless contexts.
  }
}

async function runMobileInitialization(
  deps: MobilePlatformDependencies = {}
): Promise<MobilePlatformInitResult> {
  activeDeps = deps;
  const isNative = (deps.isNativePlatform ?? (() => Capacitor.isNativePlatform()))();
  const platform = (deps.getPlatform ?? (() => Capacitor.getPlatform()))();

  if (!isNative) {
    return {
      isNative: false,
      platform: 'web',
      storageKind: sessionTokenStore.getAdapterKind(),
    };
  }

  if (platform === 'android') {
    const keystorePlugin = deps.keystorePlugin ?? SecureStoragePlugin;
    if (keystorePlugin.getPlatform) {
      await keystorePlugin.getPlatform().catch(() => undefined);
    }
    sessionTokenStore.setAdapter(createAndroidKeystoreAdapter(keystorePlugin));
  }

  const statusBar = deps.statusBar ?? StatusBar;
  await statusBar.setOverlaysWebView({ overlay: false }).catch(() => undefined);
  const initialTheme = (deps.getInitialTheme ?? readInitialResolvedTheme)();
  await syncNativeStatusBar(initialTheme, {
    isNativePlatform: () => true,
    getPlatform: () => platform,
    statusBar,
  });

  if (platform === 'android' && !backButtonHandle) {
    const appPlugin = deps.appPlugin ?? CapacitorApp;
    const navigateBack =
      deps.navigateBack ??
      (() => {
        window.history.back();
      });
    const getPathname =
      deps.getPathname ??
      (() => (typeof window !== 'undefined' ? window.location.pathname : '/'));

    backButtonHandle = await appPlugin.addListener(
      'backButton',
      (event: BackButtonListenerEvent) => {
        const currentPath = getPathname();
        if (event.canGoBack && !ROOT_EXIT_PATHS.has(currentPath)) {
          navigateBack();
          return;
        }
        void appPlugin.minimizeApp().catch(() => appPlugin.exitApp().catch(() => undefined));
      }
    );
  }

  return {
    isNative: true,
    platform,
    storageKind: sessionTokenStore.getAdapterKind(),
  };
}

/**
 * Initializes native Capacitor storage (Android Keystore), status bar, and
 * hardware back-button handlers. Must be awaited before rendering AuthProvider
 * so refresh-token bootstrap reads from Keystore rather than web sessionStorage.
 */
export function initializeMobilePlatform(
  deps?: MobilePlatformDependencies
): Promise<MobilePlatformInitResult> {
  if (!inFlightInitPromise) {
    inFlightInitPromise = runMobileInitialization(deps);
  }
  return inFlightInitPromise;
}

/**
 * Idempotent guard awaited by AuthProvider before inspecting stored tokens.
 * Resolves immediately on web or returns the in-flight/completed native init.
 */
export function ensureMobilePlatformInitialized(): Promise<MobilePlatformInitResult> {
  return initializeMobilePlatform(activeDeps);
}

/**
 * Reset helper strictly for Vitest unit tests.
 */
export async function _resetMobilePlatformForTests(): Promise<void> {
  if (backButtonHandle) {
    await backButtonHandle.remove().catch(() => undefined);
    backButtonHandle = null;
  }
  inFlightInitPromise = null;
  activeDeps = undefined;
}
