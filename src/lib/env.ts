const DEFAULT_DEV_API_BASE_URL = 'http://localhost:5000/api/v1';

function isLocalhostHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '127.0.0.1';
}

export function resolveApiBaseUrl(
  rawUrl: string | undefined = import.meta.env.VITE_API_BASE_URL,
  isProd: boolean = import.meta.env.PROD
): string {
  const candidate = rawUrl?.trim();

  if (!candidate) {
    return DEFAULT_DEV_API_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error('Invalid VITE_API_BASE_URL configuration: expected a valid http/https URL.');
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Invalid VITE_API_BASE_URL protocol: only http or https URLs are permitted.');
  }

  if (isProd && parsed.protocol !== 'https:' && !isLocalhostHost(parsed.hostname)) {
    throw new Error('Production builds require HTTPS for non-local VITE_API_BASE_URL targets.');
  }

  return parsed.toString().replace(/\/+$/, '');
}

export const API_BASE_URL = resolveApiBaseUrl();
