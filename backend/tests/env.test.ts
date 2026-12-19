import { describe, it, expect } from 'vitest';
import { parseEnv, parseTrustProxyHops } from '../src/config/env';

describe('Environment Configuration Validation', () => {
  const validEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PORT: '5000',
    DATABASE_URL: 'mysql://user:pass@localhost:3306/workforce_test',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };

  it('parses a valid environment configuration with secure defaults', () => {
    const parsed = parseEnv(validEnv);
    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(5000);
    expect(parsed.TRUST_PROXY_HOPS).toBe(0);
    expect(parsed.JWT_ACCESS_EXPIRES_IN).toBe('15m');
    expect(parsed.JWT_ISSUER).toBe('workforce-mobile-api');
    expect(parsed.JWT_AUDIENCE).toBe('workforce-mobile-client');
    expect(parsed.JWT_REFRESH_EXPIRES_DAYS).toBe(7);
  });

  it('fails fast when JWT_ACCESS_SECRET is shorter than 32 characters', () => {
    expect(() =>
      parseEnv({ ...validEnv, JWT_ACCESS_SECRET: 'too_short' })
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('fails fast when JWT_REFRESH_SECRET is missing', () => {
    const { JWT_REFRESH_SECRET: _removed, ...withoutRefresh } = validEnv;
    expect(() => parseEnv(withoutRefresh)).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('fails fast when DATABASE_URL is not a mysql:// URL', () => {
    expect(() =>
      parseEnv({ ...validEnv, DATABASE_URL: 'postgres://localhost:5432/db' })
    ).toThrow(/DATABASE_URL/);
  });

  it('validates JWT_ACCESS_EXPIRES_IN duration format and 1h maximum', () => {
    expect(parseEnv({ ...validEnv, JWT_ACCESS_EXPIRES_IN: '30s' }).JWT_ACCESS_EXPIRES_IN).toBe('30s');
    expect(parseEnv({ ...validEnv, JWT_ACCESS_EXPIRES_IN: '60m' }).JWT_ACCESS_EXPIRES_IN).toBe('60m');
    expect(parseEnv({ ...validEnv, JWT_ACCESS_EXPIRES_IN: '1h' }).JWT_ACCESS_EXPIRES_IN).toBe('1h');

    for (const invalidTtl of ['61m', '2h', '1d', '0m', '-15m', '15mins', 'abc', '900']) {
      expect(() =>
        parseEnv({ ...validEnv, JWT_ACCESS_EXPIRES_IN: invalidTtl })
      ).toThrow(/JWT_ACCESS_EXPIRES_IN/);
    }
  });

  it('validates TRUST_PROXY_HOPS and rejects boolean or invalid values', () => {
    expect(parseTrustProxyHops(undefined)).toBe(0);
    expect(parseTrustProxyHops('')).toBe(0);
    expect(parseTrustProxyHops('0')).toBe(0);
    expect(parseTrustProxyHops('1')).toBe(1);
    expect(parseTrustProxyHops('2')).toBe(2);

    for (const invalidProxy of ['true', 'false', '-1', '1.5', '11', 'abc']) {
      expect(() => parseTrustProxyHops(invalidProxy)).toThrow(/TRUST_PROXY_HOPS/);
      expect(() => parseEnv({ ...validEnv, TRUST_PROXY_HOPS: invalidProxy })).toThrow(
        /TRUST_PROXY_HOPS/
      );
    }
  });

  it('validates optional Firebase FCM credential configurations safely', () => {
    const withJson = parseEnv({
      ...validEnv,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({
        project_id: 'workforce-test-proj',
        client_email: 'fcm@workforce-test-proj.iam.gserviceaccount.com',
        private_key: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
      }),
    });
    expect(withJson.FIREBASE_SERVICE_ACCOUNT_JSON).toContain('workforce-test-proj');

    const withIndividual = parseEnv({
      ...validEnv,
      FIREBASE_PROJECT_ID: 'workforce-test-proj',
      FIREBASE_CLIENT_EMAIL: 'fcm@workforce-test-proj.iam.gserviceaccount.com',
      FIREBASE_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n',
    });
    expect(withIndividual.FIREBASE_PROJECT_ID).toBe('workforce-test-proj');

    expect(() =>
      parseEnv({
        ...validEnv,
        FIREBASE_SERVICE_ACCOUNT_JSON: '{invalid-json',
      })
    ).toThrow(/FIREBASE_SERVICE_ACCOUNT_JSON must be valid JSON/);

    expect(() =>
      parseEnv({
        ...validEnv,
        FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ project_id: 'only-project' }),
      })
    ).toThrow(/FIREBASE_SERVICE_ACCOUNT_JSON must contain/);

    expect(() =>
      parseEnv({
        ...validEnv,
        FIREBASE_PROJECT_ID: 'only-project',
      })
    ).toThrow(/must all be provided together/);
  });
});
