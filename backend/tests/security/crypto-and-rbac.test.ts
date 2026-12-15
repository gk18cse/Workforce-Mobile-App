import 'dotenv/config';
import crypto from 'node:crypto';
import express, { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app';
import { getEnv } from '../../src/config/env';
import { authorizeRoles } from '../../src/middleware/authorize';
import { AppError, errorHandler } from '../../src/middleware/errorHandler';
import { validate } from '../../src/middleware/validate';
import { loginSchema } from '../../src/modules/auth/auth.schemas';
import {
  generateOpaqueToken,
  hashPassword,
  hashToken,
  signAccessToken,
  timingSafeEqualHex,
  verifyAccessToken,
  verifyPassword,
} from '../../src/utils/crypto';

describe('Crypto & Security Middleware Unit Tests', () => {
  describe('Password and token hashing', () => {
    it('hashes passwords with bcrypt cost >= 10 and verifies matches', async () => {
      const plain = 'StrongPass!2026';
      const hashed = await hashPassword(plain);

      expect(hashed).not.toBe(plain);
      expect(hashed.startsWith('$2')).toBe(true);
      const cost = Number(hashed.split('$')[2]);
      expect(cost).toBeGreaterThanOrEqual(10);

      await expect(verifyPassword(plain, hashed)).resolves.toBe(true);
      await expect(verifyPassword('WrongPass!2026', hashed)).resolves.toBe(false);
    });

    it('generates unique opaque tokens and deterministic SHA-256 hashes', () => {
      const tokenA = generateOpaqueToken(32);
      const tokenB = generateOpaqueToken(32);

      expect(tokenA).not.toBe(tokenB);
      expect(tokenA.length).toBeGreaterThanOrEqual(40);

      const hashA1 = hashToken(tokenA);
      const hashA2 = hashToken(tokenA);
      const hashB = hashToken(tokenB);

      expect(hashA1).toHaveLength(64);
      expect(hashA1).toBe(hashA2);
      expect(hashA1).not.toBe(tokenA);
      expect(hashA1).not.toBe(hashB);
      expect(timingSafeEqualHex(hashA1, hashA2)).toBe(true);
      expect(timingSafeEqualHex(hashA1, hashB)).toBe(false);
      expect(timingSafeEqualHex(hashA1, 'abcd')).toBe(false);
    });
  });

  describe('Access JWT signing and verification', () => {
    it('signs and verifies a valid access token payload', () => {
      const payload = {
        sub: crypto.randomUUID(),
        orgId: crypto.randomUUID(),
        role: UserRole.MANAGER,
        tokenVersion: 2,
      };

      const token = signAccessToken(payload);
      const decoded = verifyAccessToken(token);
      expect(decoded).toEqual(payload);

      const env = getEnv();
      const rawVerified = jwt.verify(token, env.JWT_ACCESS_SECRET, {
        algorithms: ['HS256'],
      }) as jwt.JwtPayload;
      expect(rawVerified.iss).toBe(env.JWT_ISSUER);
      expect(rawVerified.aud).toBe(env.JWT_AUDIENCE);
    });

    it('rejects expired access tokens', () => {
      const env = getEnv();
      const expiredToken = jwt.sign(
        {
          sub: crypto.randomUUID(),
          orgId: crypto.randomUUID(),
          role: UserRole.ADMIN,
          tokenVersion: 0,
        },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '-10s',
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        }
      );

      expect(() => verifyAccessToken(expiredToken)).toThrow();
    });

    it('rejects alg: none JWTs and tokens with wrong secret, issuer, audience, or payload shape', () => {
      const env = getEnv();
      const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const body = Buffer.from(
        JSON.stringify({
          sub: crypto.randomUUID(),
          orgId: crypto.randomUUID(),
          role: UserRole.ADMIN,
          tokenVersion: 0,
          iss: env.JWT_ISSUER,
          aud: env.JWT_AUDIENCE,
          exp: Math.floor(Date.now() / 1000) + 300,
        })
      ).toString('base64url');
      expect(() => verifyAccessToken(`${header}.${body}.`)).toThrow();

      const wrongSecretToken = jwt.sign(
        {
          sub: crypto.randomUUID(),
          orgId: crypto.randomUUID(),
          role: UserRole.ADMIN,
          tokenVersion: 0,
        },
        'wrong-secret-that-is-definitely-at-least-32-chars',
        {
          algorithm: 'HS256',
          expiresIn: '5m',
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        }
      );

      expect(() => verifyAccessToken(wrongSecretToken)).toThrow();

      const wrongIssuerToken = jwt.sign(
        {
          sub: crypto.randomUUID(),
          orgId: crypto.randomUUID(),
          role: UserRole.ADMIN,
          tokenVersion: 0,
        },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '5m',
          issuer: 'untrusted-issuer',
          audience: env.JWT_AUDIENCE,
        }
      );
      expect(() => verifyAccessToken(wrongIssuerToken)).toThrow();

      const wrongAudienceToken = jwt.sign(
        {
          sub: crypto.randomUUID(),
          orgId: crypto.randomUUID(),
          role: UserRole.ADMIN,
          tokenVersion: 0,
        },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '5m',
          issuer: env.JWT_ISSUER,
          audience: 'wrong-audience',
        }
      );
      expect(() => verifyAccessToken(wrongAudienceToken)).toThrow();

      const badShapeToken = jwt.sign(
        { sub: 'not-a-uuid', role: 'SUPER_HACKER' },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '5m',
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        }
      );

      expect(() => verifyAccessToken(badShapeToken)).toThrow();
    });
  });

  describe('App trust proxy configuration', () => {
    it('disables trust proxy by default and configures numeric hops when explicitly set', () => {
      const previous = process.env.TRUST_PROXY_HOPS;
      try {
        delete process.env.TRUST_PROXY_HOPS;
        expect(createApp().get('trust proxy')).toBe(false);

        process.env.TRUST_PROXY_HOPS = '1';
        expect(createApp().get('trust proxy')).toBe(1);

        process.env.TRUST_PROXY_HOPS = 'true';
        expect(() => createApp()).toThrow(/TRUST_PROXY_HOPS/);
      } finally {
        if (previous === undefined) {
          delete process.env.TRUST_PROXY_HOPS;
        } else {
          process.env.TRUST_PROXY_HOPS = previous;
        }
      }
    });
  });

  describe('authorizeRoles and validate middleware', () => {
    function buildMiddlewareTestApp(injectedRole?: UserRole) {
      const app = express();
      app.use(express.json());

      app.use((req: Request, _res: Response, next) => {
        if (injectedRole) {
          req.user = {
            id: crypto.randomUUID(),
            organizationId: crypto.randomUUID(),
            departmentId: null,
            email: 'user@example.com',
            firstName: 'Test',
            lastName: 'User',
            role: injectedRole,
            timezone: 'UTC',
            tokenVersion: 0,
          };
        }
        next();
      });

      app.get('/admin-only', authorizeRoles(UserRole.ADMIN), (_req, res) => {
        res.status(200).json({ ok: true });
      });

      app.get(
        '/manager-or-admin',
        authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
        (_req, res) => {
          res.status(200).json({ ok: true });
        }
      );

      app.post('/strict-login', validate({ body: loginSchema }), (req, res) => {
        res.status(200).json({ email: req.body.email });
      });

      app.get('/crash', () => {
        throw new Error('Sensitive database connection string leak');
      });

      app.get('/operational', (_req, _res, next) => {
        next(new AppError('Invalid request', 400));
      });

      app.use(errorHandler);
      return app;
    }

    it('rejects unauthenticated requests with 401', async () => {
      const res = await request(buildMiddlewareTestApp()).get('/admin-only');
      expect(res.status).toBe(401);
    });

    it('enforces role boundaries for EMPLOYEE, MANAGER, and ADMIN', async () => {
      const employeeApp = buildMiddlewareTestApp(UserRole.EMPLOYEE);
      expect((await request(employeeApp).get('/admin-only')).status).toBe(403);
      expect((await request(employeeApp).get('/manager-or-admin')).status).toBe(403);

      const managerApp = buildMiddlewareTestApp(UserRole.MANAGER);
      expect((await request(managerApp).get('/admin-only')).status).toBe(403);
      expect((await request(managerApp).get('/manager-or-admin')).status).toBe(200);

      const adminApp = buildMiddlewareTestApp(UserRole.ADMIN);
      expect((await request(adminApp).get('/admin-only')).status).toBe(200);
      expect((await request(adminApp).get('/manager-or-admin')).status).toBe(200);
    });

    it('rejects unknown fields with 400 to prevent mass assignment', async () => {
      const res = await request(buildMiddlewareTestApp())
        .post('/strict-login')
        .send({
          email: 'ADMIN@Example.com',
          password: 'Password!123',
          role: 'ADMIN',
        });

      expect(res.status).toBe(400);
      expect(res.body.status).toBe('error');
      expect(res.body.message).toBe('Validation failed');
    });

    it('masks non-operational error details and stack traces in production mode', async () => {
      const previousNodeEnv = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      try {
        const res = await request(buildMiddlewareTestApp()).get('/crash');
        expect(res.status).toBe(500);
        expect(res.body.message).toBe('Internal Server Error');
        expect(res.body.stack).toBeUndefined();
      } finally {
        process.env.NODE_ENV = previousNodeEnv;
      }
    });
  });
});
