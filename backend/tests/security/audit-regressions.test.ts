import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { ApprovalStatus, AuditAction, Prisma, TaskStatus, UserRole } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { getEnv } from '../../src/config/env';
import { prisma } from '../../src/config/prisma';
import * as auditLogger from '../../src/utils/auditLogger';
import { verifyAccessToken } from '../../src/utils/crypto';

const createdOrganizationIds: string[] = [];

function uniqueTag(): string {
  return crypto.randomBytes(5).toString('hex');
}

async function registerOrgAndAdmin(app: ReturnType<typeof createApp>, prefix: string) {
  const tag = uniqueTag();
  const res = await request(app).post('/api/v1/auth/register-org').send({
    organizationName: `${prefix} Org ${tag}`,
    organizationSlug: `${prefix.toLowerCase()}-${tag}`,
    timezone: 'UTC',
    firstName: `${prefix}Admin`,
    lastName: 'User',
    email: `${prefix.toLowerCase()}-admin-${tag}@example.com`,
    password: 'StrongPass!2026',
  });
  expect(res.status).toBe(201);
  createdOrganizationIds.push(res.body.data.organization.id);
  return {
    orgId: res.body.data.organization.id as string,
    adminId: res.body.data.user.id as string,
    adminToken: res.body.data.accessToken as string,
  };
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

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(async () => {
  if (createdOrganizationIds.length > 0) {
    await prisma.organization.deleteMany({
      where: { id: { in: createdOrganizationIds } },
    });
  }
  await prisma.$disconnect();
});

describe('Phase 5 Security — OLD_PROJECT_AUDIT.md Regression Suite', () => {
  it('[CRIT-01..03 / HIGH-04] blocks legacy demo tokens, legacy hardcoded JWT secret, fallback org joining, and startup auto-seeding', async () => {
    const app = createApp();

    // [CRIT-03] Forged static demo token from old LoginPage.tsx is rejected
    const demoTokenRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', 'Bearer demo-jwt-token-2026');
    expect(demoTokenRes.status).toBe(401);

    // [CRIT-02] Old project hardcoded JWT fallback secret cannot verify tokens
    const legacyForgedJwt = jwt.sign(
      {
        sub: crypto.randomUUID(),
        orgId: crypto.randomUUID(),
        role: UserRole.ADMIN,
        tokenVersion: 0,
      },
      'workflow_management_super_secret_jwt_key_2026',
      { algorithm: 'HS256', expiresIn: '15m' }
    );
    expect(() => verifyAccessToken(legacyForgedJwt)).toThrow();
    expect(
      (
        await request(app)
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${legacyForgedJwt}`)
      ).status
    ).toBe(401);

    // [CRIT-01] Registering two organizations never joins the first org via findFirst fallback
    const firstOrg = await registerOrgAndAdmin(app, 'RegFirst');
    const secondOrg = await registerOrgAndAdmin(app, 'RegSecond');
    expect(secondOrg.orgId).not.toBe(firstOrg.orgId);

    // [HIGH-04] Server entrypoint & app never auto-seed default weak credentials
    const appSource = await fs.readFile(path.resolve(process.cwd(), 'src', 'app.ts'), 'utf8');
    const serverSource = await fs.readFile(path.resolve(process.cwd(), 'src', 'server.ts'), 'utf8');
    expect(appSource).not.toMatch(/seed/i);
    expect(serverSource).not.toMatch(/seed/i);
    const acmeDemo = await prisma.user.findUnique({ where: { email: 'admin@acme.com' } });
    expect(acmeDemo).toBeNull();
  }, 20000);

  it('[HIGH-01 / LOW-01] returns clean 400 validation errors instead of 500 on malformed payloads, bad dates/UUIDs/enums, and mass assignment', async () => {
    const app = createApp();
    const org = await registerOrgAndAdmin(app, 'ZodReg');

    // Invalid UUID param -> 400
    expect(
      (
        await request(app)
          .get('/api/v1/tasks/not-a-uuid')
          .set('Authorization', `Bearer ${org.adminToken}`)
      ).status
    ).toBe(400);

    // Invalid date / enum / NaN / unknown extra field -> 400 (never 500)
    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', `Bearer ${org.adminToken}`)
          .send({
            title: 'Malformed Task',
            workflowId: crypto.randomUUID(),
            priority: 'SUPER_URGENT',
            dueDate: 'not-a-date',
            estimatedHours: 'not-a-number',
            organizationId: crypto.randomUUID(),
          })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/api/v1/workflows')
          .set('Authorization', `Bearer ${org.adminToken}`)
          .send({ name: 'Bad Stages', stages: [] })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/audit')
          .query({ limit: 'abc', extraField: '1' })
          .set('Authorization', `Bearer ${org.adminToken}`)
      ).status
    ).toBe(400);

    // [LOW-01] User shape returned from /auth/me has single authoritative `role` field (no roleId/roleEnum)
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe(UserRole.ADMIN);
    expect(meRes.body.data.user.roleId).toBeUndefined();
    expect(meRes.body.data.user.roleEnum).toBeUndefined();
  }, 20000);

  it('[HIGH-03] rolls back multi-step createWorkflow and reportIssue atomically on transaction failure and rejects re-decision on non-PENDING approval', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'TxReg');

    // A. Force failure during second stage creation inside real MySQL createWorkflow transaction -> zero header or partial stages remain
    const failingWfName = `Rollback Flow ${tag}`;
    const origTransaction = prisma.$transaction.bind(prisma);
    let stageCreateCalls = 0;
    let midTxWorkflowsSeen = 0;
    let midTxStagesSeen = 0;

    const wfTxSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation((async (fn: unknown, opts?: unknown) => {
        if (typeof fn !== 'function') {
          return origTransaction(fn as never, opts as never);
        }
        return origTransaction(async (tx) => {
          const proxiedTx = new Proxy(tx, {
            get(target, prop, receiver) {
              if (prop === 'workflowStage') {
                const delegate = Reflect.get(target, prop, receiver);
                return new Proxy(delegate, {
                  get(tTarget, tProp, tReceiver) {
                    const val = Reflect.get(tTarget, tProp, tReceiver);
                    if (tProp === 'create' && typeof val === 'function') {
                      return async (...args: unknown[]) => {
                        stageCreateCalls += 1;
                        if (stageCreateCalls === 2) {
                          midTxWorkflowsSeen = await tx.workflow.count({
                            where: { organizationId: org.orgId, name: failingWfName },
                          });
                          midTxStagesSeen = await tx.workflowStage.count({
                            where: { workflow: { organizationId: org.orgId, name: failingWfName } },
                          });
                          throw new Error('Simulated stage 2 insertion failure inside transaction');
                        }
                        return (val as (...a: unknown[]) => Promise<unknown>).apply(tTarget, args);
                      };
                    }
                    return val;
                  },
                });
              }
              return Reflect.get(target, prop, receiver);
            },
          });
          return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(proxiedTx);
        }, opts as never);
      }) as typeof prisma.$transaction);

    try {
      const failedWfRes = await request(app)
        .post('/api/v1/workflows')
        .set('Authorization', `Bearer ${org.adminToken}`)
        .send({
          name: failingWfName,
          stages: [
            { name: 'Stage 1', orderIndex: 1, isInitial: true, requiresApproval: false },
            { name: 'Stage 2', orderIndex: 2, isFinal: true, requiresApproval: true },
          ],
        });
      expect(failedWfRes.status).toBe(500);
    } finally {
      wfTxSpy.mockRestore();
    }

    // Confirm Stage 1 + Workflow header truly existed inside uncommitted tx, then both rolled back completely
    expect(midTxWorkflowsSeen).toBe(1);
    expect(midTxStagesSeen).toBe(1);
    const remainingWorkflows = await prisma.workflow.findMany({
      where: { organizationId: org.orgId, name: failingWfName },
    });
    expect(remainingWorkflows).toHaveLength(0);
    const remainingOrphanStages = await prisma.workflowStage.findMany({
      where: { workflow: { organizationId: org.orgId, name: failingWfName } },
    });
    expect(remainingOrphanStages).toHaveLength(0);

    // B. Normal workflow creation + reportIssue rollback
    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({
        name: `Atomicity Flow ${tag}`,
        stages: [
          { name: 'Todo', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Review', orderIndex: 2, isFinal: true, requiresApproval: true },
        ],
      });
    expect(wfRes.status).toBe(201);
    const wfId = wfRes.body.data.workflow.id as string;
    const reviewStageId = wfRes.body.data.workflow.stages[1].id as string;

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Tx Task ${tag}`, workflowId: wfId });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data.task.id as string;

    // Simulate failure at final step of reportIssue -> Issue create AND Task.status=BLOCKED must BOTH roll back
    const failAuditSpy = vi
      .spyOn(auditLogger, 'recordTaskActivity')
      .mockRejectedValueOnce(new Error('Simulated mid-transaction failure'));

    try {
      const failedReportRes = await request(app)
        .post(`/api/v1/tasks/${taskId}/issues`)
        .set('Authorization', `Bearer ${org.adminToken}`)
        .send({ title: 'Should Rollback', description: 'Must not commit partial Issue/Task' });
      expect(failedReportRes.status).toBe(500);
    } finally {
      failAuditSpy.mockRestore();
    }

    const dbTaskAfterRollback = await prisma.task.findUnique({ where: { id: taskId } });
    expect(dbTaskAfterRollback?.status).toBe(TaskStatus.TODO);
    const partialIssues = await prisma.issue.count({ where: { taskId } });
    expect(partialIssues).toBe(0);

    // Move to review stage, approve once -> 200, second attempt on non-PENDING approval -> 409
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${taskId}`)
          .set('Authorization', `Bearer ${org.adminToken}`)
          .send({ version: 1, currentStageId: reviewStageId })
      ).status
    ).toBe(200);

    const pendingApprovals = await request(app)
      .get('/api/v1/approvals')
      .query({ taskId, status: ApprovalStatus.PENDING })
      .set('Authorization', `Bearer ${org.adminToken}`);
    const approvalId = pendingApprovals.body.data.items[0].id as string;

    expect(
      (
        await request(app)
          .put(`/api/v1/approvals/${approvalId}/decision`)
          .set('Authorization', `Bearer ${org.adminToken}`)
          .send({ decision: ApprovalStatus.APPROVED })
      ).status
    ).toBe(200);

    expect(
      (
        await request(app)
          .put(`/api/v1/approvals/${approvalId}/decision`)
          .set('Authorization', `Bearer ${org.adminToken}`)
          .send({ decision: ApprovalStatus.REJECTED })
      ).status
    ).toBe(409);
  }, 20000);

  it('[HIGH-06 / MED-02 / MED-04 / MED-05 / MED-07] verifies CORS allowlist, real endpoint metrics, JWT TTL claim, and TRUST_PROXY_HOPS IP handling', async () => {
    const tag = uniqueTag();

    // [HIGH-06] Allowed origin gets explicit echoed origin + credentials; disallowed origin rejected; never wildcard *
    const defaultApp = createApp();
    const allowedOriginRes = await request(defaultApp)
      .get('/health')
      .set('Origin', 'capacitor://localhost');
    expect(allowedOriginRes.status).toBe(200);
    expect(allowedOriginRes.headers['access-control-allow-origin']).toBe('capacitor://localhost');
    expect(allowedOriginRes.headers['access-control-allow-origin']).not.toBe('*');
    expect(allowedOriginRes.headers['access-control-allow-credentials']).toBe('true');

    const disallowedOriginRes = await request(defaultApp)
      .get('/health')
      .set('Origin', 'https://attacker.invalid');
    expect(disallowedOriginRes.status).toBe(500);
    expect(disallowedOriginRes.headers['access-control-allow-origin']).toBeUndefined();

    // [MED-04] Issued access token `exp - iat` reflects JWT_ACCESS_EXPIRES_IN (<= 3600s, not hardcoded 24h)
    const org = await registerOrgAndAdmin(defaultApp, 'CorsProxy');
    const decoded = jwt.decode(org.adminToken) as jwt.JwtPayload;
    expect(typeof decoded.exp).toBe('number');
    expect(typeof decoded.iat).toBe('number');
    const lifetimeSeconds = (decoded.exp as number) - (decoded.iat as number);
    expect(lifetimeSeconds).toBeLessThanOrEqual(3600);
    expect(lifetimeSeconds).toBeGreaterThan(0);
    expect(decoded.iss).toBe(getEnv().JWT_ISSUER);
    expect(decoded.aud).toBe(getEnv().JWT_AUDIENCE);

    // [MED-02 / MED-05] Dedicated issues/approvals/audit endpoints & analytics reflect real DB state
    const wfRes = await request(defaultApp)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Metrics Flow ${tag}`, stages: [{ name: 'Open', orderIndex: 1, isInitial: true }] });
    const wfId = wfRes.body.data.workflow.id as string;

    const taskRes = await request(defaultApp)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Real Metric Task ${tag}`, workflowId: wfId });
    const taskId = taskRes.body.data.task.id as string;

    await request(defaultApp)
      .post(`/api/v1/tasks/${taskId}/issues`)
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Metric Blocker ${tag}`, description: 'Real issue' });

    const issuesRes = await request(defaultApp)
      .get('/api/v1/issues')
      .query({ taskId })
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(issuesRes.status).toBe(200);
    expect(issuesRes.body.data.items).toHaveLength(1);

    const dashRes = await request(defaultApp)
      .get('/api/v1/analytics/dashboard')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.totalTasks).toBe(1);
    expect(dashRes.body.data.openIssuesCount).toBe(1);

    // [MED-07] TRUST_PROXY_HOPS=0 ignores spoofed X-Forwarded-For in AuditLog, TRUST_PROXY_HOPS=1 honors it
    const updateNoProxy = await request(defaultApp)
      .put(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${org.adminToken}`)
      .set('X-Forwarded-For', '198.51.100.77')
      .send({ version: 2, description: 'No proxy hop' });
    expect(updateNoProxy.status).toBe(200);

    const noProxyAudit = await prisma.auditLog.findFirst({
      where: {
        entityId: taskId,
        action: AuditAction.DETAILS_UPDATED,
      },
      orderBy: { createdAt: 'desc' },
    });
    expect(noProxyAudit?.ipAddress).not.toBe('198.51.100.77');

    const prevTrustProxy = process.env.TRUST_PROXY_HOPS;
    process.env.TRUST_PROXY_HOPS = '1';
    try {
      const proxyApp = createApp();
      const updateWithProxy = await request(proxyApp)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${org.adminToken}`)
        .set('X-Forwarded-For', '203.0.113.88')
        .send({ version: 3, description: 'Trusted 1 proxy hop' });
      expect(updateWithProxy.status).toBe(200);

      const proxyAudit = await prisma.auditLog.findFirst({
        where: {
          entityId: taskId,
          action: AuditAction.DETAILS_UPDATED,
        },
        orderBy: { createdAt: 'desc' },
      });
      expect(proxyAudit?.ipAddress).toBe('203.0.113.88');
    } finally {
      if (prevTrustProxy === undefined) {
        delete process.env.TRUST_PROXY_HOPS;
      } else {
        process.env.TRUST_PROXY_HOPS = prevTrustProxy;
      }
    }
  }, 25000);
});
