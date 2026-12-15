import 'dotenv/config';
import crypto from 'node:crypto';
import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { getEnv } from '../../src/config/env';
import { prisma } from '../../src/config/prisma';
import { authenticate } from '../../src/middleware/authenticate';
import { authorizeRoles } from '../../src/middleware/authorize';
import { errorHandler } from '../../src/middleware/errorHandler';
import { authMailer } from '../../src/modules/auth/auth.mailer';
import { generateOpaqueToken, hashToken } from '../../src/utils/crypto';

const createdOrganizationIds: string[] = [];

function uniqueTag(): string {
  return crypto.randomBytes(6).toString('hex');
}

beforeAll(async () => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await prisma.$connect();
      return;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}, 20000);

afterAll(async () => {
  if (createdOrganizationIds.length > 0) {
    await prisma.organization.deleteMany({
      where: { id: { in: createdOrganizationIds } },
    });
  }
  await prisma.$disconnect();
});

describe('Auth Integration & Security Lifecycle Tests', () => {
  describe('Organization registration and invite-only user creation', () => {
    const app = createApp();

    it('creates a new organization with an initial ADMIN and stores hashed credentials', async () => {
      const tag = uniqueTag();
      const email = `admin-${tag}@example.com`;
      const password = 'AdminStrong!2026';

      const res = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Org ${tag}`,
        organizationSlug: `org-${tag}`,
        timezone: 'Asia/Kolkata',
        firstName: 'Ada',
        lastName: 'Lovelace',
        email,
        password,
        deviceInfo: 'Vitest-Client',
      });

      expect(res.status).toBe(201);
      expect(res.body.status).toBe('success');
      expect(res.body.data.organization.slug).toBe(`org-${tag}`);
      expect(res.body.data.user.role).toBe(UserRole.ADMIN);
      expect(res.body.data.user.email).toBe(email);
      expect(res.body.data.user.passwordHash).toBeUndefined();
      expect(typeof res.body.data.accessToken).toBe('string');
      expect(typeof res.body.data.refreshToken).toBe('string');

      createdOrganizationIds.push(res.body.data.organization.id);

      const dbUser = await prisma.user.findUnique({
        where: { id: res.body.data.user.id },
      });
      expect(dbUser).not.toBeNull();
      expect(dbUser?.passwordHash).not.toBe(password);
      expect(dbUser?.role).toBe(UserRole.ADMIN);

      const dbRefresh = await prisma.refreshToken.findFirst({
        where: { userId: res.body.data.user.id },
      });
      expect(dbRefresh).not.toBeNull();
      expect(dbRefresh?.tokenHash).not.toBe(res.body.data.refreshToken);
      expect(dbRefresh?.tokenHash).toBe(hashToken(res.body.data.refreshToken));
    }, 15000);

    it('rejects client-supplied role/organizationId and does not expose public signup', async () => {
      const tag = uniqueTag();

      const withRoleRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Bad Org ${tag}`,
        firstName: 'Bad',
        lastName: 'Actor',
        email: `bad-${tag}@example.com`,
        password: 'StrongPass!2026',
        role: 'EMPLOYEE',
      });
      expect(withRoleRes.status).toBe(400);

      const withOrgIdRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Bad Org ${tag}`,
        firstName: 'Bad',
        lastName: 'Actor',
        email: `bad2-${tag}@example.com`,
        password: 'StrongPass!2026',
        organizationId: crypto.randomUUID(),
      });
      expect(withOrgIdRes.status).toBe(400);

      const publicRegisterRes = await request(app).post('/api/v1/auth/register').send({
        email: `pub-${tag}@example.com`,
        password: 'StrongPass!2026',
      });
      expect(publicRegisterRes.status).toBe(404);
    });

    it('allows invite-only registration and enforces invitation role, single-use, and expiry', async () => {
      const tag = uniqueTag();
      const orgRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Invite Org ${tag}`,
        organizationSlug: `invite-org-${tag}`,
        firstName: 'Owner',
        lastName: 'Admin',
        email: `owner-${tag}@example.com`,
        password: 'OwnerPass!2026',
      });
      expect(orgRes.status).toBe(201);
      const orgId = orgRes.body.data.organization.id as string;
      const adminId = orgRes.body.data.user.id as string;
      createdOrganizationIds.push(orgId);

      const rawInviteToken = generateOpaqueToken(32);
      const inviteEmail = `employee-${tag}@example.com`;
      await prisma.invitation.create({
        data: {
          organizationId: orgId,
          invitedById: adminId,
          email: inviteEmail,
          role: UserRole.EMPLOYEE,
          tokenHash: hashToken(rawInviteToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        },
      });

      // Client cannot escalate role or override organizationId on accept-invite
      const escalationRes = await request(app).post('/api/v1/auth/accept-invite').send({
        token: rawInviteToken,
        firstName: 'Grace',
        lastName: 'Hopper',
        password: 'EmployeePass!2026',
        role: 'ADMIN',
      });
      expect(escalationRes.status).toBe(400);

      // Valid accept-invite succeeds and binds to invited org & role
      const acceptRes = await request(app).post('/api/v1/auth/accept-invite').send({
        token: rawInviteToken,
        firstName: 'Grace',
        lastName: 'Hopper',
        password: 'EmployeePass!2026',
      });
      expect(acceptRes.status).toBe(201);
      expect(acceptRes.body.data.user.email).toBe(inviteEmail);
      expect(acceptRes.body.data.user.organizationId).toBe(orgId);
      expect(acceptRes.body.data.user.role).toBe(UserRole.EMPLOYEE);
      expect(acceptRes.body.data.user.passwordHash).toBeUndefined();

      // Reusing the same invite token is rejected
      const reuseInviteRes = await request(app).post('/api/v1/auth/accept-invite').send({
        token: rawInviteToken,
        firstName: 'Grace',
        lastName: 'Hopper',
        password: 'EmployeePass!2026',
      });
      expect(reuseInviteRes.status).toBe(409);

      // Expired invite token is rejected
      const expiredToken = generateOpaqueToken(32);
      await prisma.invitation.create({
        data: {
          organizationId: orgId,
          invitedById: adminId,
          email: `expired-${tag}@example.com`,
          role: UserRole.MANAGER,
          tokenHash: hashToken(expiredToken),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      const expiredRes = await request(app).post('/api/v1/auth/accept-invite').send({
        token: expiredToken,
        firstName: 'Late',
        lastName: 'User',
        password: 'ManagerPass!2026',
      });
      expect(expiredRes.status).toBe(400);
    }, 15000);
  });

  describe('Login, logout, tokenVersion invalidation, and authorization boundaries', () => {
    const app = createApp();

    it('handles valid login, failed login, logout family revocation, and tokenVersion/deactivation checks', async () => {
      const tag = uniqueTag();
      const email = `session-${tag}@example.com`;
      const password = 'SessionPass!2026';

      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Session Org ${tag}`,
        organizationSlug: `session-org-${tag}`,
        firstName: 'Linus',
        lastName: 'Torvalds',
        email,
        password,
      });
      expect(regRes.status).toBe(201);
      const orgId = regRes.body.data.organization.id as string;
      const userId = regRes.body.data.user.id as string;
      createdOrganizationIds.push(orgId);

      // Wrong password -> 401
      const wrongPassRes = await request(app).post('/api/v1/auth/login').send({
        email,
        password: 'WrongPassword!123',
      });
      expect(wrongPassRes.status).toBe(401);

      // Non-existent user -> 401
      const missingUserRes = await request(app).post('/api/v1/auth/login').send({
        email: `nonexistent-${tag}@example.com`,
        password,
      });
      expect(missingUserRes.status).toBe(401);

      // Successful login -> 200
      const loginRes = await request(app).post('/api/v1/auth/login').send({
        email,
        password,
      });
      expect(loginRes.status).toBe(200);
      const { accessToken, refreshToken } = loginRes.body.data as {
        accessToken: string;
        refreshToken: string;
      };

      // Access /me with valid token -> 200
      const meRes = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.user.email).toBe(email);
      expect(meRes.body.data.user.passwordHash).toBeUndefined();

      // Missing / invalid / expired access tokens -> 401
      expect((await request(app).get('/api/v1/auth/me')).status).toBe(401);
      expect(
        (await request(app).get('/api/v1/auth/me').set('Authorization', 'Bearer invalid.jwt.token')).status
      ).toBe(401);

      const env = getEnv();
      const expiredJwt = jwt.sign(
        { sub: userId, orgId, role: UserRole.ADMIN, tokenVersion: 0 },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '-5s',
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        }
      );
      expect(
        (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${expiredJwt}`)).status
      ).toBe(401);

      // alg: none unsigned JWT -> 401
      const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
      const algNoneBody = Buffer.from(
        JSON.stringify({
          sub: userId,
          orgId,
          role: UserRole.ADMIN,
          tokenVersion: 0,
          iss: env.JWT_ISSUER,
          aud: env.JWT_AUDIENCE,
          exp: Math.floor(Date.now() / 1000) + 300,
        })
      ).toString('base64url');
      expect(
        (
          await request(app)
            .get('/api/v1/auth/me')
            .set('Authorization', `Bearer ${algNoneHeader}.${algNoneBody}.`)
        ).status
      ).toBe(401);

      // Mismatched organizationId in JWT payload -> 401
      const mismatchedOrgJwt = jwt.sign(
        { sub: userId, orgId: crypto.randomUUID(), role: UserRole.ADMIN, tokenVersion: 0 },
        env.JWT_ACCESS_SECRET,
        {
          algorithm: 'HS256',
          expiresIn: '5m',
          issuer: env.JWT_ISSUER,
          audience: env.JWT_AUDIENCE,
        }
      );
      expect(
        (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${mismatchedOrgJwt}`)).status
      ).toBe(401);

      // Logout revokes refresh token family
      const logoutRes = await request(app).post('/api/v1/auth/logout').send({
        refreshToken,
      });
      expect(logoutRes.status).toBe(200);

      const refreshAfterLogout = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken,
      });
      expect(refreshAfterLogout.status).toBe(401);

      // Incrementing tokenVersion invalidates existing accessToken immediately
      await prisma.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });
      const meAfterVersionBump = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meAfterVersionBump.status).toBe(401);

      // Re-login works with updated tokenVersion, then deactivation blocks both /me and /login
      const reloginRes = await request(app).post('/api/v1/auth/login').send({
        email,
        password,
      });
      expect(reloginRes.status).toBe(200);
      const freshAccessToken = reloginRes.body.data.accessToken as string;

      await prisma.user.update({
        where: { id: userId },
        data: { isActive: false },
      });

      const meWhileDeactivated = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${freshAccessToken}`);
      expect(meWhileDeactivated.status).toBe(401);

      const loginWhileDeactivated = await request(app).post('/api/v1/auth/login').send({
        email,
        password,
      });
      expect(loginWhileDeactivated.status).toBe(403);
    }, 15000);

    it('enforces authenticate + authorizeRoles boundaries against real DB users', async () => {
      const tag = uniqueTag();
      const orgRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `RBAC Org ${tag}`,
        organizationSlug: `rbac-org-${tag}`,
        firstName: 'Admin',
        lastName: 'User',
        email: `rbac-admin-${tag}@example.com`,
        password: 'RbacPass!2026',
      });
      expect(orgRes.status).toBe(201);
      const orgId = orgRes.body.data.organization.id as string;
      const adminId = orgRes.body.data.user.id as string;
      const adminToken = orgRes.body.data.accessToken as string;
      createdOrganizationIds.push(orgId);

      const empInviteToken = generateOpaqueToken(32);
      await prisma.invitation.create({
        data: {
          organizationId: orgId,
          invitedById: adminId,
          email: `rbac-emp-${tag}@example.com`,
          role: UserRole.EMPLOYEE,
          tokenHash: hashToken(empInviteToken),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });
      const empRes = await request(app).post('/api/v1/auth/accept-invite').send({
        token: empInviteToken,
        firstName: 'Emp',
        lastName: 'User',
        password: 'RbacPass!2026',
      });
      const empToken = empRes.body.data.accessToken as string;

      const boundaryApp = express();
      boundaryApp.use(express.json());
      boundaryApp.get(
        '/protected/admin',
        authenticate,
        authorizeRoles(UserRole.ADMIN),
        (req, res) => {
          res.status(200).json({ role: req.user?.role });
        }
      );
      boundaryApp.get(
        '/protected/manage',
        authenticate,
        authorizeRoles(UserRole.ADMIN, UserRole.MANAGER),
        (req, res) => {
          res.status(200).json({ role: req.user?.role });
        }
      );
      boundaryApp.use(errorHandler);

      expect(
        (await request(boundaryApp).get('/protected/admin').set('Authorization', `Bearer ${empToken}`)).status
      ).toBe(403);
      expect(
        (await request(boundaryApp).get('/protected/manage').set('Authorization', `Bearer ${empToken}`)).status
      ).toBe(403);
      expect(
        (await request(boundaryApp).get('/protected/admin').set('Authorization', `Bearer ${adminToken}`)).status
      ).toBe(200);
    }, 15000);
  });

  describe('Refresh token rotation and family reuse detection', () => {
    const app = createApp();

    it('rotates refresh tokens and revokes the entire token family when reuse is detected', async () => {
      const tag = uniqueTag();
      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Rotation Org ${tag}`,
        organizationSlug: `rotation-org-${tag}`,
        firstName: 'Alan',
        lastName: 'Turing',
        email: `turing-${tag}@example.com`,
        password: 'RotatePass!2026',
      });
      expect(regRes.status).toBe(201);
      createdOrganizationIds.push(regRes.body.data.organization.id);

      const initialRefreshToken = regRes.body.data.refreshToken as string;

      // Legitimate rotation 1 -> produces token2
      const rotate1 = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: initialRefreshToken,
      });
      expect(rotate1.status).toBe(200);
      const rotatedToken2 = rotate1.body.data.refreshToken as string;
      expect(rotatedToken2).not.toBe(initialRefreshToken);

      // Replay of already-rotated initialRefreshToken -> reuse detected!
      const replayRes = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: initialRefreshToken,
      });
      expect(replayRes.status).toBe(401);

      // Entire family (including rotatedToken2) must now be revoked
      const afterReuseRes = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: rotatedToken2,
      });
      expect(afterReuseRes.status).toBe(401);
    });

    it('rejects expired or unknown refresh tokens', async () => {
      const tag = uniqueTag();
      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Expired RT Org ${tag}`,
        organizationSlug: `expired-rt-${tag}`,
        firstName: 'Time',
        lastName: 'Check',
        email: `expired-rt-${tag}@example.com`,
        password: 'ExpirePass!2026',
      });
      expect(regRes.status).toBe(201);
      const userId = regRes.body.data.user.id as string;
      const orgId = regRes.body.data.organization.id as string;
      createdOrganizationIds.push(orgId);

      const expiredRefresh = generateOpaqueToken(64);
      await prisma.refreshToken.create({
        data: {
          userId,
          organizationId: orgId,
          tokenHash: hashToken(expiredRefresh),
          familyId: crypto.randomUUID(),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      const expiredRes = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: expiredRefresh,
      });
      expect(expiredRes.status).toBe(401);

      const unknownRes = await request(app).post('/api/v1/auth/refresh').send({
        refreshToken: generateOpaqueToken(64),
      });
      expect(unknownRes.status).toBe(401);
    });
  });

  describe('Password reset lifecycle and single-use security', () => {
    const app = createApp();

    it('issues hashed single-use reset tokens, invalidates sessions on reset, and prevents email enumeration', async () => {
      const tag = uniqueTag();
      const email = `reset-${tag}@example.com`;
      const oldPassword = 'OldPassword!2026';
      const newPassword = 'NewPassword!2026';

      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Reset Org ${tag}`,
        organizationSlug: `reset-org-${tag}`,
        firstName: 'Marie',
        lastName: 'Curie',
        email,
        password: oldPassword,
      });
      expect(regRes.status).toBe(201);
      createdOrganizationIds.push(regRes.body.data.organization.id);
      const oldAccessToken = regRes.body.data.accessToken as string;
      const oldRefreshToken = regRes.body.data.refreshToken as string;

      let capturedResetToken = '';
      const mailerSpy = vi
        .spyOn(authMailer, 'sendPasswordReset')
        .mockImplementation(async (payload) => {
          capturedResetToken = payload.resetToken;
        });

      try {
        // Unknown email returns generic 200 and does not call mailer
        const unknownForgotRes = await request(app).post('/api/v1/auth/forgot-password').send({
          email: `nobody-${tag}@example.com`,
        });
        expect(unknownForgotRes.status).toBe(200);
        expect(mailerSpy).not.toHaveBeenCalled();

        // Known email returns identical generic 200 without leaking token in HTTP response
        const knownForgotRes = await request(app).post('/api/v1/auth/forgot-password').send({
          email,
        });
        expect(knownForgotRes.status).toBe(200);
        expect(knownForgotRes.body.data.message).toBe(unknownForgotRes.body.data.message);
        expect(JSON.stringify(knownForgotRes.body)).not.toContain(capturedResetToken);
        expect(mailerSpy).toHaveBeenCalledTimes(1);
        expect(capturedResetToken.length).toBeGreaterThanOrEqual(32);

        // Stored DB token is hashed, not plaintext
        const resetDbRecord = await prisma.passwordResetToken.findFirst({
          where: { userId: regRes.body.data.user.id },
        });
        expect(resetDbRecord).not.toBeNull();
        expect(resetDbRecord?.tokenHash).toBe(hashToken(capturedResetToken));
        expect(resetDbRecord?.tokenHash).not.toBe(capturedResetToken);

        // Reset password succeeds
        const resetRes = await request(app).post('/api/v1/auth/reset-password').send({
          token: capturedResetToken,
          newPassword,
        });
        expect(resetRes.status).toBe(200);

        // Reset token cannot be reused
        const reuseResetRes = await request(app).post('/api/v1/auth/reset-password').send({
          token: capturedResetToken,
          newPassword: 'AnotherPassword!2026',
        });
        expect(reuseResetRes.status).toBe(400);

        // Old access token and old refresh token are invalidated
        expect(
          (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${oldAccessToken}`)).status
        ).toBe(401);
        expect(
          (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: oldRefreshToken })).status
        ).toBe(401);

        // Old password fails; new password succeeds
        expect(
          (await request(app).post('/api/v1/auth/login').send({ email, password: oldPassword })).status
        ).toBe(401);
        expect(
          (await request(app).post('/api/v1/auth/login').send({ email, password: newPassword })).status
        ).toBe(200);
      } finally {
        mailerSpy.mockRestore();
      }
    }, 15000);

    it('rejects expired password reset tokens', async () => {
      const tag = uniqueTag();
      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Expired Reset Org ${tag}`,
        organizationSlug: `expired-reset-${tag}`,
        firstName: 'Nikola',
        lastName: 'Tesla',
        email: `tesla-${tag}@example.com`,
        password: 'TeslaPass!2026',
      });
      expect(regRes.status).toBe(201);
      createdOrganizationIds.push(regRes.body.data.organization.id);

      const expiredResetToken = generateOpaqueToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: regRes.body.data.user.id,
          tokenHash: hashToken(expiredResetToken),
          expiresAt: new Date(Date.now() - 60_000),
        },
      });

      const res = await request(app).post('/api/v1/auth/reset-password').send({
        token: expiredResetToken,
        newPassword: 'UpdatedTesla!2026',
      });
      expect(res.status).toBe(400);
    });
  });

  describe('Auth rate limiting', () => {
    const app = createApp();

    it('enforces brute-force rate limit on login endpoint', async () => {
      const email = `ratelimit-${uniqueTag()}@example.com`;
      let got429 = false;

      for (let i = 0; i < 18; i++) {
        const res = await request(app).post('/api/v1/auth/login').send({
          email,
          password: 'WrongPassword!123',
        });
        if (res.status === 429) {
          got429 = true;
          break;
        }
      }

      expect(got429).toBe(true);
    }, 15000);
  });

  describe('Hardening: concurrent races, malformed/unknown tokens, and endpoint rate limits', () => {
    it('rejects malformed and unknown invitation and password reset tokens', async () => {
      const app = createApp();

      const malformedInvite = await request(app).post('/api/v1/auth/accept-invite').send({
        token: 'short',
        firstName: 'Bad',
        lastName: 'Token',
        password: 'StrongPass!2026',
      });
      expect(malformedInvite.status).toBe(400);

      const unknownInvite = await request(app).post('/api/v1/auth/accept-invite').send({
        token: generateOpaqueToken(32),
        firstName: 'Unknown',
        lastName: 'Token',
        password: 'StrongPass!2026',
      });
      expect(unknownInvite.status).toBe(400);

      const malformedReset = await request(app).post('/api/v1/auth/reset-password').send({
        token: 'short',
        newPassword: 'StrongPass!2026',
      });
      expect(malformedReset.status).toBe(400);

      const unknownReset = await request(app).post('/api/v1/auth/reset-password').send({
        token: generateOpaqueToken(32),
        newPassword: 'StrongPass!2026',
      });
      expect(unknownReset.status).toBe(400);
    });

    it('handles concurrent invitation acceptance safely (at most one succeeds)', async () => {
      const app = createApp();
      const tag = uniqueTag();

      const orgRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Race Invite Org ${tag}`,
        organizationSlug: `race-invite-${tag}`,
        firstName: 'Owner',
        lastName: 'Admin',
        email: `race-owner-${tag}@example.com`,
        password: 'OwnerPass!2026',
      });
      expect(orgRes.status).toBe(201);
      const orgId = orgRes.body.data.organization.id as string;
      const adminId = orgRes.body.data.user.id as string;
      createdOrganizationIds.push(orgId);

      const rawInviteToken = generateOpaqueToken(32);
      await prisma.invitation.create({
        data: {
          organizationId: orgId,
          invitedById: adminId,
          email: `race-emp-${tag}@example.com`,
          role: UserRole.EMPLOYEE,
          tokenHash: hashToken(rawInviteToken),
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });

      const [resA, resB] = await Promise.all([
        request(app).post('/api/v1/auth/accept-invite').send({
          token: rawInviteToken,
          firstName: 'First',
          lastName: 'Race',
          password: 'EmployeePass!2026',
        }),
        request(app).post('/api/v1/auth/accept-invite').send({
          token: rawInviteToken,
          firstName: 'Second',
          lastName: 'Race',
          password: 'EmployeePass!2026',
        }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);
    });

    it('handles concurrent refresh requests without leaving active family tokens and validates org consistency', async () => {
      const app = createApp();
      const tag = uniqueTag();

      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Race RT Org ${tag}`,
        organizationSlug: `race-rt-${tag}`,
        firstName: 'Concurrent',
        lastName: 'Refresh',
        email: `race-rt-${tag}@example.com`,
        password: 'RotatePass!2026',
      });
      expect(regRes.status).toBe(201);
      const orgId = regRes.body.data.organization.id as string;
      const userId = regRes.body.data.user.id as string;
      createdOrganizationIds.push(orgId);

      const initialRefresh = regRes.body.data.refreshToken as string;

      const [resA, resB] = await Promise.all([
        request(app).post('/api/v1/auth/refresh').send({ refreshToken: initialRefresh }),
        request(app).post('/api/v1/auth/refresh').send({ refreshToken: initialRefresh }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 401]);

      const winnerRes = resA.status === 200 ? resA : resB;
      const winnerRefreshToken = winnerRes.body.data.refreshToken as string;

      // Because concurrent reuse was detected by the losing request, the winner token's family is also revoked
      const followUpRes = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: winnerRefreshToken });
      expect(followUpRes.status).toBe(401);

      // Organization consistency check: token pointing to a different org than user is rejected & revoked
      const otherOrg = await prisma.organization.create({
        data: { name: `Other Org ${tag}`, slug: `other-org-${tag}` },
      });
      createdOrganizationIds.push(otherOrg.id);

      const mismatchedRt = generateOpaqueToken(64);
      const mismatchedFamilyId = crypto.randomUUID();
      await prisma.refreshToken.create({
        data: {
          userId,
          organizationId: otherOrg.id,
          tokenHash: hashToken(mismatchedRt),
          familyId: mismatchedFamilyId,
          expiresAt: new Date(Date.now() + 3600_000),
        },
      });

      const mismatchRes = await request(app)
        .post('/api/v1/auth/refresh')
        .send({ refreshToken: mismatchedRt });
      expect(mismatchRes.status).toBe(401);

      const revokedMismatched = await prisma.refreshToken.findFirst({
        where: { familyId: mismatchedFamilyId },
      });
      expect(revokedMismatched?.revokedAt).not.toBeNull();
    });

    it('handles concurrent password reset requests atomically (single-use)', async () => {
      const app = createApp();
      const tag = uniqueTag();

      const regRes = await request(app).post('/api/v1/auth/register-org').send({
        organizationName: `Race Reset Org ${tag}`,
        organizationSlug: `race-reset-${tag}`,
        firstName: 'Reset',
        lastName: 'Race',
        email: `race-reset-${tag}@example.com`,
        password: 'OldPassword!2026',
      });
      expect(regRes.status).toBe(201);
      createdOrganizationIds.push(regRes.body.data.organization.id);

      const rawResetToken = generateOpaqueToken(32);
      await prisma.passwordResetToken.create({
        data: {
          userId: regRes.body.data.user.id,
          tokenHash: hashToken(rawResetToken),
          expiresAt: new Date(Date.now() + 30 * 60 * 1000),
        },
      });

      const [resA, resB] = await Promise.all([
        request(app).post('/api/v1/auth/reset-password').send({
          token: rawResetToken,
          newPassword: 'NewPasswordA!2026',
        }),
        request(app).post('/api/v1/auth/reset-password').send({
          token: rawResetToken,
          newPassword: 'NewPasswordB!2026',
        }),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([200, 400]);
    }, 15000);

    it('enforces secondary per-account login throttling across IPs while preserving per-IP protection', async () => {
      const previousTrustProxy = process.env.TRUST_PROXY_HOPS;
      process.env.TRUST_PROXY_HOPS = '1';
      const app = createApp();

      try {
        const tag = uniqueTag();
        const victimEmail = `victim-${tag}@example.com`;
        const otherEmail = `other-${tag}@example.com`;
        const password = 'AccountLimit!2026';

        const regRes = await request(app).post('/api/v1/auth/register-org').send({
          organizationName: `Acct Limit Org ${tag}`,
          organizationSlug: `acct-limit-${tag}`,
          firstName: 'Target',
          lastName: 'User',
          email: victimEmail,
          password,
        });
        expect(regRes.status).toBe(201);
        const orgId = regRes.body.data.organization.id as string;
        const adminId = regRes.body.data.user.id as string;
        createdOrganizationIds.push(orgId);

        const inviteToken = generateOpaqueToken(32);
        await prisma.invitation.create({
          data: {
            organizationId: orgId,
            invitedById: adminId,
            email: otherEmail,
            role: UserRole.EMPLOYEE,
            tokenHash: hashToken(inviteToken),
            expiresAt: new Date(Date.now() + 3600_000),
          },
        });
        const otherReg = await request(app).post('/api/v1/auth/accept-invite').send({
          token: inviteToken,
          firstName: 'Other',
          lastName: 'User',
          password,
        });
        expect(otherReg.status).toBe(201);

        // Successful logins do not consume the failed-attempt account limiter
        for (let i = 0; i < 3; i++) {
          const okRes = await request(app)
            .post('/api/v1/auth/login')
            .set('X-Forwarded-For', `198.51.100.${i + 1}`)
            .send({ email: victimEmail, password });
          expect(okRes.status).toBe(200);
        }

        // 10 failed login attempts from distinct IPs hit the secondary per-account limit on attempt 11
        for (let i = 0; i < 10; i++) {
          const failRes = await request(app)
            .post('/api/v1/auth/login')
            .set('X-Forwarded-For', `203.0.113.${i + 1}`)
            .send({ email: victimEmail, password: 'WrongPassword!123' });
          expect(failRes.status).toBe(401);
        }

        const blockedAcctRes = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', '203.0.113.200')
          .send({ email: victimEmail, password: 'WrongPassword!123' });
        expect(blockedAcctRes.status).toBe(429);

        // Unrelated account on the same app is unaffected
        const otherOkRes = await request(app)
          .post('/api/v1/auth/login')
          .set('X-Forwarded-For', '203.0.113.201')
          .send({ email: otherEmail, password });
        expect(otherOkRes.status).toBe(200);
      } finally {
        if (previousTrustProxy === undefined) {
          delete process.env.TRUST_PROXY_HOPS;
        } else {
          process.env.TRUST_PROXY_HOPS = previousTrustProxy;
        }
      }
    }, 15000);

    it('enforces rate limits on forgot-password, register-org, and refresh endpoints', async () => {
      const forgotApp = createApp();
      let forgot429 = false;
      for (let i = 0; i < 8; i++) {
        const res = await request(forgotApp).post('/api/v1/auth/forgot-password').send({
          email: `nonexistent-${i}@example.com`,
        });
        if (res.status === 429) {
          forgot429 = true;
          break;
        }
      }
      expect(forgot429).toBe(true);

      const registerApp = createApp();
      let register429 = false;
      for (let i = 0; i < 13; i++) {
        const res = await request(registerApp).post('/api/v1/auth/register-org').send({});
        if (res.status === 429) {
          register429 = true;
          break;
        }
      }
      expect(register429).toBe(true);

      const refreshApp = createApp();
      let refresh429 = false;
      for (let i = 0; i < 33; i++) {
        const res = await request(refreshApp).post('/api/v1/auth/refresh').send({
          refreshToken: 'short',
        });
        if (res.status === 429) {
          refresh429 = true;
          break;
        }
      }
      expect(refresh429).toBe(true);
    });
  });
});
