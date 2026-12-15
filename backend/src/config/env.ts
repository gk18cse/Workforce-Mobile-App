import { z } from 'zod';

const MAX_ACCESS_TOKEN_TTL_SECONDS = 3600; // 1 hour

const DURATION_MULTIPLIERS: Record<'s' | 'm' | 'h', number> = {
  s: 1,
  m: 60,
  h: 3600,
};

export function parseAccessTokenTtlSeconds(value: string): number | null {
  const trimmed = value.trim();
  const match = /^([1-9]\d*)(s|m|h)$/.exec(trimmed);
  if (!match) {
    return null;
  }

  const amount = Number(match[1]);
  const unit = match[2] as 's' | 'm' | 'h';
  if (!Number.isSafeInteger(amount)) {
    return null;
  }

  return amount * DURATION_MULTIPLIERS[unit];
}

const trustProxyHopsSchema = z
  .string()
  .optional()
  .transform((val) => (val === undefined || val.trim() === '' ? '0' : val.trim()))
  .refine((val) => /^(?:0|[1-9]\d*)$/.test(val), {
    message: 'TRUST_PROXY_HOPS must be a non-negative integer between 0 and 10',
  })
  .transform((val) => Number(val))
  .refine((val) => Number.isSafeInteger(val) && val >= 0 && val <= 10, {
    message: 'TRUST_PROXY_HOPS must be between 0 and 10',
  });

export function parseTrustProxyHops(rawValue: string | undefined = process.env.TRUST_PROXY_HOPS): number {
  const result = trustProxyHopsSchema.safeParse(rawValue);
  if (!result.success) {
    const formatted = result.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid TRUST_PROXY_HOPS configuration: ${formatted}`);
  }
  return result.data;
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  TRUST_PROXY_HOPS: trustProxyHopsSchema,
  CORS_ORIGINS: z.string().optional().default(''),
  DATABASE_URL: z
    .string()
    .min(1, 'DATABASE_URL is required')
    .refine((val) => val.startsWith('mysql://'), {
      message: 'DATABASE_URL must be a valid mysql:// connection string',
    }),
  JWT_ACCESS_SECRET: z
    .string()
    .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters long'),
  JWT_REFRESH_SECRET: z
    .string()
    .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters long'),
  JWT_ACCESS_EXPIRES_IN: z
    .string()
    .trim()
    .default('15m')
    .refine((val) => parseAccessTokenTtlSeconds(val) !== null, {
      message: 'JWT_ACCESS_EXPIRES_IN must use a valid duration format (<number><s|m|h>, e.g. 15m, 1h)',
    })
    .refine((val) => {
      const ttl = parseAccessTokenTtlSeconds(val);
      return ttl !== null && ttl >= 1 && ttl <= MAX_ACCESS_TOKEN_TTL_SECONDS;
    }, {
      message: 'JWT_ACCESS_EXPIRES_IN must not exceed 1h (3600 seconds)',
    }),
  JWT_ISSUER: z
    .string()
    .trim()
    .min(1, 'JWT_ISSUER cannot be empty')
    .max(128)
    .default('workforce-mobile-api'),
  JWT_AUDIENCE: z
    .string()
    .trim()
    .min(1, 'JWT_AUDIENCE cannot be empty')
    .max(128)
    .default('workforce-mobile-client'),
  JWT_REFRESH_EXPIRES_DAYS: z.coerce.number().int().positive().default(7),
});

export type AppEnv = z.infer<typeof envSchema>;

export function parseEnv(rawEnv: NodeJS.ProcessEnv = process.env): AppEnv {
  const result = envSchema.safeParse(rawEnv);
  if (!result.success) {
    const formatted = result.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return result.data;
}

export function getEnv(): AppEnv {
  return parseEnv(process.env);
}
