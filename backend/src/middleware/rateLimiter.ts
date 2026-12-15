import { Request } from 'express';
import { ipKeyGenerator, rateLimit, RateLimitRequestHandler } from 'express-rate-limit';
import { hashToken } from '../utils/crypto';

function createRateLimiter(
  windowMs: number,
  limit: number,
  message: string
): RateLimitRequestHandler {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
      status: 'error',
      statusCode: 429,
      message,
    },
  });
}

function getHashedAccountKey(req: Request): string {
  const rawEmail = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  if (!rawEmail) {
    return ipKeyGenerator(req.ip ?? '');
  }
  // Hash normalized email so raw PII is never stored in rate-limit memory keys.
  return `acct:${hashToken(`login-acct:${rawEmail}`)}`;
}

export interface AuthRateLimiters {
  login: RateLimitRequestHandler;
  loginAccount: RateLimitRequestHandler;
  register: RateLimitRequestHandler;
  passwordReset: RateLimitRequestHandler;
  refresh: RateLimitRequestHandler;
  api: RateLimitRequestHandler;
}

export function createRateLimiters(): AuthRateLimiters {
  const fifteenMinutesMs = 15 * 60 * 1000;

  return {
    login: createRateLimiter(
      fifteenMinutesMs,
      15,
      'Too many login attempts. Please try again later.'
    ),
    loginAccount: rateLimit({
      windowMs: fifteenMinutesMs,
      limit: 10,
      skipSuccessfulRequests: true,
      keyGenerator: getHashedAccountKey,
      validate: { keyGeneratorIpFallback: false },
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: {
        status: 'error',
        statusCode: 429,
        message: 'Too many failed login attempts for this account. Please try again later.',
      },
    }),
    register: createRateLimiter(
      fifteenMinutesMs,
      10,
      'Too many registration attempts. Please try again later.'
    ),
    passwordReset: createRateLimiter(
      fifteenMinutesMs,
      5,
      'Too many password reset requests. Please try again later.'
    ),
    refresh: createRateLimiter(
      fifteenMinutesMs,
      30,
      'Too many session refresh requests. Please try again later.'
    ),
    api: createRateLimiter(
      fifteenMinutesMs,
      300,
      'Too many requests. Please slow down.'
    ),
  };
}
