import type {
  ApiErrorEnvelope,
  ApiFieldError,
  ApiSuccessEnvelope,
  AuthTokenResponse,
} from '../types/auth';
import { API_BASE_URL } from './env';
import { sessionTokenStore, SessionTokenStore } from './secureStorage';

export class ApiError extends Error {
  public readonly statusCode: number;
  public readonly fieldErrors: ApiFieldError[] | undefined;
  public readonly isNetworkError: boolean;
  public readonly isAuthError: boolean;

  constructor(
    message: string,
    statusCode: number,
    options?: {
      fieldErrors?: ApiFieldError[];
      isNetworkError?: boolean;
    }
  ) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.fieldErrors = options?.fieldErrors;
    this.isNetworkError = options?.isNetworkError ?? false;
    this.isAuthError = statusCode === 401;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  requiresAuth?: boolean;
  signal?: AbortSignal;
}

export interface ApiClientConfig {
  baseUrl?: string;
  tokenStore?: SessionTokenStore;
  fetchFn?: typeof fetch;
}

type SessionRefreshedListener = (session: AuthTokenResponse) => void;
type SessionExpiredListener = (reason: string) => void;

const REFRESH_EXCLUDED_PATHS = new Set([
  '/auth/login',
  '/auth/refresh',
  '/auth/register-org',
  '/auth/accept-invite',
  '/auth/forgot-password',
  '/auth/reset-password',
  '/auth/logout',
]);

function normalizePath(path: string): string {
  const withoutQuery = path.split('?')[0] ?? path;
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return obj.status === 'error' && typeof obj.message === 'string';
}

function isSuccessEnvelope<T>(value: unknown): value is ApiSuccessEnvelope<T> {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return obj.status === 'success' && 'data' in obj;
}

function isAuthTokenResponse(value: unknown): value is AuthTokenResponse {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const obj = value as Record<string, unknown>;
  return (
    typeof obj.accessToken === 'string' &&
    typeof obj.refreshToken === 'string' &&
    typeof obj.user === 'object' &&
    obj.user !== null
  );
}

export function createApiClient(config: ApiClientConfig = {}) {
  const baseUrl = (config.baseUrl ?? API_BASE_URL).replace(/\/+$/, '');
  const tokenStore = config.tokenStore ?? sessionTokenStore;
  const invokeFetch: typeof fetch = (...args) =>
    config.fetchFn ? config.fetchFn(...args) : globalThis.fetch(...args);

  let inFlightRefresh: Promise<AuthTokenResponse> | null = null;
  const refreshedListeners = new Set<SessionRefreshedListener>();
  const expiredListeners = new Set<SessionExpiredListener>();

  function notifyRefreshed(session: AuthTokenResponse): void {
    for (const listener of refreshedListeners) {
      listener(session);
    }
  }

  function notifyExpired(reason: string): void {
    for (const listener of expiredListeners) {
      listener(reason);
    }
  }

  async function parseResponseBody(response: Response): Promise<unknown> {
    if (response.status === 204) {
      return null;
    }

    const contentType = response.headers.get('content-type') ?? '';
    if (contentType.includes('application/json')) {
      try {
        return await response.json();
      } catch {
        return null;
      }
    }

    const text = await response.text();
    if (!text) {
      return null;
    }

    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }

  function buildErrorFromResponse(status: number, payload: unknown): ApiError {
    if (isErrorEnvelope(payload)) {
      return new ApiError(payload.message, payload.statusCode || status, {
        fieldErrors: Array.isArray(payload.errors) ? payload.errors : undefined,
      });
    }

    if (status === 401) {
      return new ApiError('Your session is invalid or has expired.', 401);
    }
    if (status === 403) {
      return new ApiError('You do not have permission to perform this action.', 403);
    }
    if (status === 429) {
      return new ApiError('Too many requests. Please wait a moment and try again.', 429);
    }
    if (status >= 500) {
      return new ApiError('A server error occurred. Please try again later.', status);
    }

    return new ApiError(`Request failed with status ${status}.`, status);
  }

  async function performFetch(url: string, init: RequestInit): Promise<Response> {
    try {
      return await invokeFetch(url, init);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw new ApiError(
        'Unable to reach the server. Check your network connection and API URL.',
        0,
        { isNetworkError: true }
      );
    }
  }

  async function executeSingleFlightRefresh(failedWithAccessToken: string | null): Promise<string> {
    if (inFlightRefresh) {
      const refreshed = await inFlightRefresh;
      return refreshed.accessToken;
    }

    const latestAccessToken = tokenStore.getAccessToken();
    if (
      failedWithAccessToken !== null &&
      latestAccessToken !== null &&
      latestAccessToken !== failedWithAccessToken
    ) {
      return latestAccessToken;
    }

    const refreshPromise = (async (): Promise<AuthTokenResponse> => {
      const refreshToken = await tokenStore.getRefreshToken();
      if (!refreshToken) {
        await tokenStore.clear();
        const reason = 'Session expired. Please sign in again.';
        notifyExpired(reason);
        throw new ApiError(reason, 401);
      }

      try {
        const response = await performFetch(`${baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ refreshToken }),
        });

        const parsed = await parseResponseBody(response);
        if (!response.ok || !isSuccessEnvelope<unknown>(parsed) || !isAuthTokenResponse(parsed.data)) {
          throw buildErrorFromResponse(response.status, parsed);
        }

        await tokenStore.setTokens({
          accessToken: parsed.data.accessToken,
          refreshToken: parsed.data.refreshToken,
        });
        notifyRefreshed(parsed.data);
        return parsed.data;
      } catch (error) {
        await tokenStore.clear();
        const reason =
          error instanceof ApiError
            ? error.message
            : 'Your session expired. Please sign in again.';
        notifyExpired(reason);
        throw error;
      }
    })();

    inFlightRefresh = refreshPromise;
    try {
      const result = await refreshPromise;
      return result.accessToken;
    } finally {
      if (inFlightRefresh === refreshPromise) {
        inFlightRefresh = null;
      }
    }
  }

  async function sendRequest<T>(
    path: string,
    options: ApiRequestOptions = {},
    hasRetried: boolean = false
  ): Promise<T> {
    const normalizedPath = normalizePath(path);
    const fullPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${baseUrl}${fullPath}`;
    const requiresAuth = options.requiresAuth ?? true;

    const headers: Record<string, string> = {
      Accept: 'application/json',
      ...options.headers,
    };

    let serializedBody: BodyInit | undefined;
    if (options.body !== undefined) {
      if (options.body instanceof FormData || typeof options.body === 'string') {
        serializedBody = options.body;
      } else {
        headers['Content-Type'] = headers['Content-Type'] ?? 'application/json';
        serializedBody = JSON.stringify(options.body);
      }
    }

    const usedAccessToken = requiresAuth ? tokenStore.getAccessToken() : null;
    if (usedAccessToken) {
      headers.Authorization = `Bearer ${usedAccessToken}`;
    }

    const response = await performFetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: serializedBody,
      signal: options.signal,
    });

    if (
      response.status === 401 &&
      requiresAuth &&
      !hasRetried &&
      !REFRESH_EXCLUDED_PATHS.has(normalizedPath)
    ) {
      await executeSingleFlightRefresh(usedAccessToken);
      return sendRequest<T>(path, options, true);
    }

    const parsed = await parseResponseBody(response);

    if (!response.ok) {
      if (response.status === 401 && hasRetried && requiresAuth) {
        await tokenStore.clear();
        notifyExpired('Your session is no longer valid. Please sign in again.');
      }
      throw buildErrorFromResponse(response.status, parsed);
    }

    if (!isSuccessEnvelope<T>(parsed)) {
      throw new ApiError('Unexpected API response format from server.', response.status);
    }

    return parsed.data;
  }

  async function downloadBlob(
    path: string,
    options: Omit<ApiRequestOptions, 'method' | 'body'> = {},
    hasRetried: boolean = false
  ): Promise<{ blob: Blob; contentType: string; fileName: string | null }> {
    const normalizedPath = normalizePath(path);
    const fullPath = path.startsWith('/') ? path : `/${path}`;
    const url = `${baseUrl}${fullPath}`;
    const requiresAuth = options.requiresAuth ?? true;

    const headers: Record<string, string> = {
      ...options.headers,
    };

    const usedAccessToken = requiresAuth ? tokenStore.getAccessToken() : null;
    if (usedAccessToken) {
      headers.Authorization = `Bearer ${usedAccessToken}`;
    }

    const response = await performFetch(url, {
      method: 'GET',
      headers,
      signal: options.signal,
    });

    if (
      response.status === 401 &&
      requiresAuth &&
      !hasRetried &&
      !REFRESH_EXCLUDED_PATHS.has(normalizedPath)
    ) {
      await executeSingleFlightRefresh(usedAccessToken);
      return downloadBlob(path, options, true);
    }

    if (!response.ok) {
      const parsed = await parseResponseBody(response);
      if (response.status === 401 && hasRetried && requiresAuth) {
        await tokenStore.clear();
        notifyExpired('Your session is no longer valid. Please sign in again.');
      }
      throw buildErrorFromResponse(response.status, parsed);
    }

    const disposition = response.headers.get('content-disposition') ?? '';
    const utf8Match = /filename\*=UTF-8''([^;]+)/i.exec(disposition);
    const basicMatch = /filename="?([^";]+)"?/i.exec(disposition);
    let fileName: string | null = null;
    if (utf8Match?.[1]) {
      try {
        fileName = decodeURIComponent(utf8Match[1]);
      } catch {
        fileName = utf8Match[1];
      }
    } else if (basicMatch?.[1]) {
      fileName = basicMatch[1];
    }

    const blob = await response.blob();
    return {
      blob,
      contentType: response.headers.get('content-type') ?? 'application/octet-stream',
      fileName,
    };
  }

  return {
    baseUrl,
    request: <T>(path: string, options?: ApiRequestOptions) => sendRequest<T>(path, options, false),
    get: <T>(path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      sendRequest<T>(path, { ...options, method: 'GET' }, false),
    getBlob: (path: string, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      downloadBlob(path, options, false),
    post: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      sendRequest<T>(path, { ...options, method: 'POST', body }, false),
    put: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      sendRequest<T>(path, { ...options, method: 'PUT', body }, false),
    patch: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      sendRequest<T>(path, { ...options, method: 'PATCH', body }, false),
    delete: <T>(path: string, body?: unknown, options?: Omit<ApiRequestOptions, 'method' | 'body'>) =>
      sendRequest<T>(path, { ...options, method: 'DELETE', body }, false),
    refreshSession: () => executeSingleFlightRefresh(tokenStore.getAccessToken()),
    onSessionRefreshed(listener: SessionRefreshedListener): () => void {
      refreshedListeners.add(listener);
      return () => {
        refreshedListeners.delete(listener);
      };
    },
    onSessionExpired(listener: SessionExpiredListener): () => void {
      expiredListeners.add(listener);
      return () => {
        expiredListeners.delete(listener);
      };
    },
  };
}

export const apiClient = createApiClient();
