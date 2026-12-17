import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthUser } from '../types/auth';
import { ApiError, createApiClient } from './apiClient';
import { resolveApiBaseUrl } from './env';
import {
  createAndroidKeystoreAdapter,
  MemoryStorageAdapter,
  SessionTokenStore,
  WebSessionStorageAdapter,
} from './secureStorage';

function makeJsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const sampleUser: AuthUser = {
  id: '11111111-1111-1111-1111-111111111111',
  organizationId: '22222222-2222-2222-2222-222222222222',
  departmentId: null,
  email: 'admin@acme.test',
  firstName: 'Ada',
  lastName: 'Lovelace',
  avatarUrl: null,
  role: 'ADMIN',
  timezone: 'UTC',
  isActive: true,
  createdAt: '2026-12-17T00:00:00.000Z',
  updatedAt: '2026-12-17T00:00:00.000Z',
};

describe('Frontend Config, Secure Storage & API Client', () => {
  beforeEach(() => {
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it('validates VITE_API_BASE_URL safely and strips trailing slashes', () => {
    expect(resolveApiBaseUrl(undefined, false)).toBe('http://localhost:5000/api/v1');
    expect(resolveApiBaseUrl('https://api.workforce.test/api/v1/', true)).toBe(
      'https://api.workforce.test/api/v1'
    );
    expect(() => resolveApiBaseUrl('not-a-url', false)).toThrow(/Invalid VITE_API_BASE_URL/);
    expect(() => resolveApiBaseUrl('javascript:alert(1)', false)).toThrow(/protocol/i);
    expect(() => resolveApiBaseUrl('http://api.example.com/api/v1', true)).toThrow(/HTTPS/i);
  });

  it('keeps access tokens out of Web Storage and abstracts Android Keystore adapters', async () => {
    const webStore = new SessionTokenStore(new WebSessionStorageAdapter());
    await webStore.setTokens({
      accessToken: 'secret-access-jwt',
      refreshToken: 'opaque-refresh-token',
    });

    expect(webStore.getAccessToken()).toBe('secret-access-jwt');
    await expect(webStore.getRefreshToken()).resolves.toBe('opaque-refresh-token');
    expect(JSON.stringify(window.localStorage)).not.toContain('secret-access-jwt');
    expect(JSON.stringify(window.localStorage)).not.toContain('opaque-refresh-token');
    expect(JSON.stringify(window.sessionStorage)).not.toContain('secret-access-jwt');

    await webStore.clear();
    expect(webStore.getAccessToken()).toBeNull();
    await expect(webStore.getRefreshToken()).resolves.toBeNull();

    const nativeStore = new Map<string, string>();
    const androidAdapter = createAndroidKeystoreAdapter({
      async get({ key }) {
        return { value: nativeStore.get(key) ?? null };
      },
      async set({ key, value }) {
        nativeStore.set(key, value);
      },
      async remove({ key }) {
        nativeStore.delete(key);
      },
    });
    expect(androidAdapter.kind).toBe('android-keystore');
    await androidAdapter.setItem('rt', 'native-rt-value');
    await expect(androidAdapter.getItem('rt')).resolves.toBe('native-rt-value');
    await androidAdapter.removeItem('rt');
    await expect(androidAdapter.getItem('rt')).resolves.toBeNull();
  });

  it('refreshes on 401 and coalesces multiple simultaneous 401 responses into a single refresh call', async () => {
    const tokenStore = new SessionTokenStore(new MemoryStorageAdapter());
    await tokenStore.setTokens({
      accessToken: 'expired-access-token',
      refreshToken: 'initial-refresh-token',
    });

    let refreshCallCount = 0;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const authHeader = (init?.headers as Record<string, string> | undefined)?.Authorization;

      if (url.endsWith('/auth/refresh')) {
        refreshCallCount += 1;
        await new Promise((resolve) => setTimeout(resolve, 20));
        return makeJsonResponse(200, {
          status: 'success',
          data: {
            user: sampleUser,
            accessToken: 'fresh-access-token',
            refreshToken: 'rotated-refresh-token',
          },
        });
      }

      if (authHeader === 'Bearer fresh-access-token') {
        return makeJsonResponse(200, {
          status: 'success',
          data: { endpoint: url.split('/').pop() },
        });
      }

      return makeJsonResponse(401, {
        status: 'error',
        statusCode: 401,
        message: 'Invalid or expired access token',
      });
    });

    const client = createApiClient({
      baseUrl: 'http://localhost:5000/api/v1',
      tokenStore,
      fetchFn: fetchMock as unknown as typeof fetch,
    });

    const [res1, res2, res3] = await Promise.all([
      client.get<{ endpoint: string }>('/tasks'),
      client.get<{ endpoint: string }>('/projects'),
      client.get<{ endpoint: string }>('/auth/me'),
    ]);

    expect(refreshCallCount).toBe(1);
    expect(res1.endpoint).toBe('tasks');
    expect(res2.endpoint).toBe('projects');
    expect(res3.endpoint).toBe('me');
    expect(tokenStore.getAccessToken()).toBe('fresh-access-token');
    await expect(tokenStore.getRefreshToken()).resolves.toBe('rotated-refresh-token');
  });

  it('clears session on refresh failure and prevents infinite refresh loops on repeated 401', async () => {
    const tokenStore = new SessionTokenStore(new MemoryStorageAdapter());
    await tokenStore.setTokens({
      accessToken: 'expired-access-token',
      refreshToken: 'revoked-refresh-token',
    });

    const expiredHandler = vi.fn();
    let refreshAttempts = 0;

    const failRefreshFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) {
        refreshAttempts += 1;
        return makeJsonResponse(401, {
          status: 'error',
          statusCode: 401,
          message: 'Refresh token reuse detected. Session revoked.',
        });
      }
      return makeJsonResponse(401, {
        status: 'error',
        statusCode: 401,
        message: 'Invalid or expired access token',
      });
    });

    const client = createApiClient({
      baseUrl: 'http://localhost:5000/api/v1',
      tokenStore,
      fetchFn: failRefreshFetch as unknown as typeof fetch,
    });
    client.onSessionExpired(expiredHandler);

    await expect(client.get('/auth/me')).rejects.toMatchObject({
      statusCode: 401,
      message: 'Refresh token reuse detected. Session revoked.',
    });
    expect(refreshAttempts).toBe(1);
    expect(tokenStore.getAccessToken()).toBeNull();
    await expect(tokenStore.getRefreshToken()).resolves.toBeNull();
    expect(expiredHandler).toHaveBeenCalledWith('Refresh token reuse detected. Session revoked.');

    // Even if refresh succeeds, a second 401 on retry must NOT loop forever
    await tokenStore.setTokens({
      accessToken: 'stale-token',
      refreshToken: 'valid-refresh',
    });
    let loopRefreshCount = 0;
    const always401ProtectedFetch = vi.fn(async (input: RequestInfo | URL) => {
      if (String(input).endsWith('/auth/refresh')) {
        loopRefreshCount += 1;
        return makeJsonResponse(200, {
          status: 'success',
          data: {
            user: sampleUser,
            accessToken: 'new-token-still-rejected',
            refreshToken: 'new-rt',
          },
        });
      }
      return makeJsonResponse(401, {
        status: 'error',
        statusCode: 401,
        message: 'Session has been invalidated',
      });
    });

    const nonLoopClient = createApiClient({
      baseUrl: 'http://localhost:5000/api/v1',
      tokenStore,
      fetchFn: always401ProtectedFetch as unknown as typeof fetch,
    });
    await expect(nonLoopClient.get('/auth/me')).rejects.toBeInstanceOf(ApiError);
    expect(loopRefreshCount).toBe(1);
    expect(tokenStore.getAccessToken()).toBeNull();
  });

  it('surfaces backend validation errors and network errors explicitly without silent fallbacks', async () => {
    const tokenStore = new SessionTokenStore(new MemoryStorageAdapter());

    const validationFetch = vi.fn(async () =>
      makeJsonResponse(400, {
        status: 'error',
        statusCode: 400,
        message: 'Validation failed',
        errors: [{ path: 'email', message: 'Invalid email address' }],
      })
    );

    const validationClient = createApiClient({
      baseUrl: 'http://localhost:5000/api/v1',
      tokenStore,
      fetchFn: validationFetch as unknown as typeof fetch,
    });

    await expect(
      validationClient.post('/auth/login', { email: 'bad', password: 'x' }, { requiresAuth: false })
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Validation failed',
      isNetworkError: false,
      fieldErrors: [{ path: 'email', message: 'Invalid email address' }],
    });

    const networkFetch = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    const networkClient = createApiClient({
      baseUrl: 'http://localhost:5000/api/v1',
      tokenStore,
      fetchFn: networkFetch as unknown as typeof fetch,
    });

    await expect(
      networkClient.post('/auth/login', { email: 'a@b.com', password: 'x' }, { requiresAuth: false })
    ).rejects.toMatchObject({
      statusCode: 0,
      isNetworkError: true,
    });
  });
});
