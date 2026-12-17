export interface SecureStorageAdapter {
  readonly kind: 'web-session' | 'android-keystore' | 'memory';
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

/**
 * Native bridge contract for Phase 10 Android integration
 * (e.g. `@aparajita/capacitor-secure-storage` backed by Android Keystore).
 * Do NOT back this interface with `@capacitor/preferences` (unencrypted SharedPreferences).
 */
export interface NativeKeystorePlugin {
  get(options: { key: string }): Promise<{ value: string | null }>;
  set(options: { key: string; value: string }): Promise<void>;
  remove(options: { key: string }): Promise<void>;
}

const REFRESH_TOKEN_STORAGE_KEY = 'workforce.auth.refreshToken';

export class MemoryStorageAdapter implements SecureStorageAdapter {
  public readonly kind = 'memory' as const;
  private readonly store = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.store.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.store.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.store.delete(key);
  }
}

/**
 * Web storage adapter keeping the refresh token in sessionStorage with a memory fallback.
 * NOTE: Browser sessionStorage is NOT equivalent to hardware-backed Android Keystore
 * encryption; access tokens are kept strictly in JavaScript memory and never written to Web Storage.
 */
export class WebSessionStorageAdapter implements SecureStorageAdapter {
  public readonly kind = 'web-session' as const;
  private readonly fallback = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        return window.sessionStorage.getItem(key);
      }
    } catch {
      // Fallback to memory when sessionStorage access is blocked by browser privacy settings.
    }
    return this.fallback.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.setItem(key, value);
        return;
      }
    } catch {
      // Fallback to memory when sessionStorage access is blocked.
    }
    this.fallback.set(key, value);
  }

  async removeItem(key: string): Promise<void> {
    try {
      if (typeof window !== 'undefined' && window.sessionStorage) {
        window.sessionStorage.removeItem(key);
      }
    } catch {
      // Ignore storage errors on cleanup.
    }
    this.fallback.delete(key);
  }
}

export function createAndroidKeystoreAdapter(plugin: NativeKeystorePlugin): SecureStorageAdapter {
  return {
    kind: 'android-keystore',
    async getItem(key: string): Promise<string | null> {
      const result = await plugin.get({ key });
      return result.value ?? null;
    },
    async setItem(key: string, value: string): Promise<void> {
      await plugin.set({ key, value });
    },
    async removeItem(key: string): Promise<void> {
      await plugin.remove({ key });
    },
  };
}

function createDefaultStorageAdapter(): SecureStorageAdapter {
  return new WebSessionStorageAdapter();
}

export class SessionTokenStore {
  private accessTokenInMemory: string | null = null;
  private adapter: SecureStorageAdapter;

  constructor(adapter: SecureStorageAdapter = createDefaultStorageAdapter()) {
    this.adapter = adapter;
  }

  getAccessToken(): string | null {
    return this.accessTokenInMemory;
  }

  async getRefreshToken(): Promise<string | null> {
    return this.adapter.getItem(REFRESH_TOKEN_STORAGE_KEY);
  }

  async setTokens(tokens: { accessToken: string; refreshToken: string }): Promise<void> {
    this.accessTokenInMemory = tokens.accessToken;
    await this.adapter.setItem(REFRESH_TOKEN_STORAGE_KEY, tokens.refreshToken);
  }

  async clear(): Promise<void> {
    this.accessTokenInMemory = null;
    await this.adapter.removeItem(REFRESH_TOKEN_STORAGE_KEY);
  }

  setAdapter(nextAdapter: SecureStorageAdapter): void {
    this.adapter = nextAdapter;
  }

  getAdapterKind(): SecureStorageAdapter['kind'] {
    return this.adapter.kind;
  }
}

export const sessionTokenStore = new SessionTokenStore();
