import { describe, it, expect } from 'vitest';
import { parseEnv } from '../src/config/env';

describe('Environment Configuration Validation', () => {
  const validEnv: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PORT: '5000',
    DATABASE_URL: 'mysql://user:pass@localhost:3306/workforce_test',
    JWT_ACCESS_SECRET: 'a'.repeat(32),
    JWT_REFRESH_SECRET: 'b'.repeat(32),
  };

  it('parses a valid environment configuration', () => {
    const parsed = parseEnv(validEnv);
    expect(parsed.NODE_ENV).toBe('test');
    expect(parsed.PORT).toBe(5000);
    expect(parsed.JWT_ACCESS_EXPIRES_IN).toBe('15m');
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
});
