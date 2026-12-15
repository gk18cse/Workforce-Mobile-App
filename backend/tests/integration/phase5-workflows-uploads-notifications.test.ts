import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import {
  ApprovalStatus,
  AuditAction,
  NotificationType,
  Prisma,
  PushStatus,
  TaskStatus,
  UserRole,
} from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { MAX_ATTACHMENT_SIZE_BYTES } from '../../src/middleware/upload';
import { authMailer } from '../../src/modules/auth/auth.mailer';
import * as auditLogger from '../../src/utils/auditLogger';

const createdOrganizationIds: string[] = [];

function uniqueTag(): string {
  return crypto.randomBytes(5).toString('hex');
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function serializeAuditState(state: unknown): string | null {
  if (state === undefined || state === null) {
    return null;
  }
  return typeof state === 'string' ? state : JSON.stringify(state);
}

async function persistTaskActivityInTx(
  tx: Prisma.TransactionClient,
  input: auditLogger.TaskActivityInput
): Promise<void> {
  const previousState = serializeAuditState(input.previousState);
  const newState = serializeAuditState(input.newState);

  await tx.taskActivityLog.create({
    data: {
      organizationId: input.organizationId,
      taskId: input.taskId,
      actorId: input.actorId,
      action: input.action,
      previousState,
      newState,
      remarks: input.remarks ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });

  await tx.auditLog.create({
    data: {
      organizationId: input.organizationId,
      actorId: input.actorId,
      entityType: 'Task',
      entityId: input.taskId,
      action: input.action,
      previousState,
      newState,
      remarks: input.remarks ?? null,
      ipAddress: input.ipAddress ?? null,
    },
  });
}

function wrapTxForBarrier(
  tx: Prisma.TransactionClient,
  hooks: {
    beforeTaskUpdateMany?: () => Promise<void>;
    beforeQueryRaw?: () => Promise<void>;
  }
): Prisma.TransactionClient {
  return new Proxy(tx, {
    get(target, prop, receiver) {
      if (prop === 'task' && hooks.beforeTaskUpdateMany) {
        const taskDelegate = Reflect.get(target, prop, receiver);
        const beforeUpdateMany = hooks.beforeTaskUpdateMany;
        return new Proxy(taskDelegate, {
          get(tTarget, tProp, tReceiver) {
            const val = Reflect.get(tTarget, tProp, tReceiver);
            if (tProp === 'updateMany' && typeof val === 'function') {
              return async (...args: unknown[]) => {
                await beforeUpdateMany();
                return (val as (...a: unknown[]) => Promise<unknown>).apply(tTarget, args);
              };
            }
            return val;
          },
        });
      }

      if (prop === '$queryRaw' && hooks.beforeQueryRaw) {
        const origQueryRaw = Reflect.get(target, prop, receiver) as (
          ...a: unknown[]
        ) => Promise<unknown>;
        const beforeQueryRaw = hooks.beforeQueryRaw;
        return async (...args: unknown[]) => {
          await beforeQueryRaw();
          return origQueryRaw.apply(target, args);
        };
      }

      return Reflect.get(target, prop, receiver);
    },
  });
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

async function inviteAndAcceptUser(
  app: ReturnType<typeof createApp>,
  adminToken: string,
  email: string,
  role: UserRole
) {
  let capturedInviteToken = '';
  const spy = vi
    .spyOn(authMailer, 'sendInvitation')
    .mockImplementation(async (payload) => {
      capturedInviteToken = payload.inviteToken;
    });

  try {
    const inviteRes = await request(app)
      .post('/api/v1/users/invite')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ email, role });
    expect(inviteRes.status).toBe(201);
  } finally {
    spy.mockRestore();
  }

  const acceptRes = await request(app).post('/api/v1/auth/accept-invite').send({
    token: capturedInviteToken,
    firstName: role,
    lastName: 'Member',
    password: 'MemberPass!2026',
  });
  expect(acceptRes.status).toBe(201);
  return {
    id: acceptRes.body.data.user.id as string,
    token: acceptRes.body.data.accessToken as string,
    email,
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

    for (const orgId of createdOrganizationIds) {
      const orgUploadDir = path.resolve(process.cwd(), 'storage', 'attachments', orgId);
      await fs.rm(orgUploadDir, { recursive: true, force: true });
    }
  }
  await prisma.$disconnect();
});

describe('Phase 5 Integration — Concurrency, Attendance, File Uploads & Persistent Notifications', () => {
  it('deterministically synchronizes overlapping MySQL transactions for concurrent task updates, stage transitions, and both approval-vs-update orderings', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'ConcTask');
    const mgr = await inviteAndAcceptUser(app, org.adminToken, `ct-mgr-${tag}@example.com`, UserRole.MANAGER);
    const emp = await inviteAndAcceptUser(app, org.adminToken, `ct-emp-${tag}@example.com`, UserRole.EMPLOYEE);

    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Parallel Flow ${tag}`,
        stages: [
          { name: 'Backlog', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Approval Gate', orderIndex: 2, isFinal: true, requiresApproval: true },
        ],
      });
    expect(wfRes.status).toBe(201);
    const wfId = wfRes.body.data.workflow.id as string;
    const gateStageId = wfRes.body.data.workflow.stages[1].id as string;

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `Race Task ${tag}`, workflowId: wfId, assigneeId: emp.id });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data.task.id as string;

    // 1. Overlapping concurrent task updates sharing version 1 (cyclic transaction barrier at task.updateMany)
    const origTx1 = prisma.$transaction.bind(prisma);
    const updTx1Ready = createDeferred<void>();
    const updTx2Ready = createDeferred<void>();
    const releaseUpdates = createDeferred<void>();
    let updateTxCounter = 0;

    const updTxSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation((async (fn: unknown, opts?: unknown) => {
        if (typeof fn !== 'function') {
          return origTx1(fn as never, opts as never);
        }
        const txIdx = ++updateTxCounter;
        return origTx1(async (tx) => {
          const proxied = wrapTxForBarrier(tx, {
            beforeTaskUpdateMany: async () => {
              if (txIdx === 1) {
                updTx1Ready.resolve();
              } else if (txIdx === 2) {
                updTx2Ready.resolve();
              }
              await releaseUpdates.promise;
            },
          });
          return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(proxied);
        }, opts as never);
      }) as typeof prisma.$transaction);

    try {
      const upd1Promise = request(app)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ version: 1, title: `Updated A ${tag}` })
        .then((res) => res);
      const upd2Promise = request(app)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ version: 1, title: `Updated B ${tag}` })
        .then((res) => res);

      await Promise.all([updTx1Ready.promise, updTx2Ready.promise]);
      releaseUpdates.resolve();

      const [upd1, upd2] = await Promise.all([upd1Promise, upd2Promise]);
      expect([upd1.status, upd2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    } finally {
      releaseUpdates.resolve();
      updTxSpy.mockRestore();
    }

    const afterUpd = await prisma.task.findUnique({ where: { id: taskId } });
    expect(afterUpd?.version).toBe(2);

    // 2. Overlapping concurrent stage transitions into approval-gated stage sharing version 2
    const origTx2 = prisma.$transaction.bind(prisma);
    const stageTx1Ready = createDeferred<void>();
    const stageTx2Ready = createDeferred<void>();
    const releaseStages = createDeferred<void>();
    let stageTxCounter = 0;

    const stageTxSpy = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation((async (fn: unknown, opts?: unknown) => {
        if (typeof fn !== 'function') {
          return origTx2(fn as never, opts as never);
        }
        const txIdx = ++stageTxCounter;
        return origTx2(async (tx) => {
          const proxied = wrapTxForBarrier(tx, {
            beforeTaskUpdateMany: async () => {
              if (txIdx === 1) {
                stageTx1Ready.resolve();
              } else if (txIdx === 2) {
                stageTx2Ready.resolve();
              }
              await releaseStages.promise;
            },
          });
          return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(proxied);
        }, opts as never);
      }) as typeof prisma.$transaction);

    try {
      const stage1Promise = request(app)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${emp.token}`)
        .send({ version: 2, currentStageId: gateStageId })
        .then((res) => res);
      const stage2Promise = request(app)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ version: 2, currentStageId: gateStageId })
        .then((res) => res);

      await Promise.all([stageTx1Ready.promise, stageTx2Ready.promise]);
      releaseStages.resolve();

      const [stage1, stage2] = await Promise.all([stage1Promise, stage2Promise]);
      expect([stage1.status, stage2.status].sort((a, b) => a - b)).toEqual([200, 409]);
    } finally {
      releaseStages.resolve();
      stageTxSpy.mockRestore();
    }

    const approvalsCreated = await prisma.approval.findMany({
      where: { taskId, stageId: gateStageId, status: ApprovalStatus.PENDING },
    });
    expect(approvalsCreated).toHaveLength(1);
    const approvalId = approvalsCreated[0].id;

    // 3A. Explicit Ordering A: processApprovalDecision acquires Task FOR UPDATE first -> concurrent task update with stale version 3 returns 409
    const approvalHoldsLock = createDeferred<void>();
    const allowApprovalCommit = createDeferred<void>();
    const updateReachedBarrier = createDeferred<void>();

    const auditSpy3A = vi
      .spyOn(auditLogger, 'recordTaskActivity')
      .mockImplementation(async (tx, input) => {
        if (input.action === AuditAction.APPROVAL_ACTIONED && input.taskId === taskId) {
          approvalHoldsLock.resolve();
          await allowApprovalCommit.promise;
        }
        return persistTaskActivityInTx(tx, input);
      });

    const origTx3A = prisma.$transaction.bind(prisma);
    let txCall3A = 0;
    const txSpy3A = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation((async (fn: unknown, opts?: unknown) => {
        if (typeof fn !== 'function') {
          return origTx3A(fn as never, opts as never);
        }
        const callNum = ++txCall3A;
        return origTx3A(async (tx) => {
          if (callNum === 2) {
            // Second transaction is updateTask entering MySQL while approval holds Task FOR UPDATE lock
            const proxied = wrapTxForBarrier(tx, {
              beforeTaskUpdateMany: async () => {
                updateReachedBarrier.resolve();
              },
            });
            return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(proxied);
          }
          return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(tx);
        }, opts as never);
      }) as typeof prisma.$transaction);

    try {
      const decPromise = request(app)
        .put(`/api/v1/approvals/${approvalId}/decision`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ decision: ApprovalStatus.APPROVED, comments: 'Approved first' })
        .then((res) => res);

      await approvalHoldsLock.promise;

      const staleUpdatePromise = request(app)
        .put(`/api/v1/tasks/${taskId}`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ version: 3, actualHours: 5 })
        .then((res) => res);

      await updateReachedBarrier.promise;
      allowApprovalCommit.resolve();

      const [decRes, staleUpdateRes] = await Promise.all([decPromise, staleUpdatePromise]);
      expect(decRes.status).toBe(200);
      expect(staleUpdateRes.status).toBe(409);
    } finally {
      allowApprovalCommit.resolve();
      txSpy3A.mockRestore();
      auditSpy3A.mockRestore();
    }

    const taskAfter3A = await prisma.task.findUnique({ where: { id: taskId } });
    expect(taskAfter3A?.status).toBe(TaskStatus.COMPLETED);
    expect(taskAfter3A?.version).toBe(4);
    expect(taskAfter3A?.actualHours).toBeNull();

    // 3B. Explicit Ordering B: updateTask acquires Task X-lock first (actualHours: 7, version 2->3) while approval awaits Task FOR UPDATE -> both commit cleanly with no lost update
    const task2Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `OrderB Task ${tag}`, workflowId: wfId, assigneeId: emp.id });
    expect(task2Res.status).toBe(201);
    const task2Id = task2Res.body.data.task.id as string;

    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${task2Id}`)
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ version: 1, currentStageId: gateStageId })
      ).status
    ).toBe(200);

    const approval2List = await prisma.approval.findMany({
      where: { taskId: task2Id, status: ApprovalStatus.PENDING },
    });
    expect(approval2List).toHaveLength(1);
    const approval2Id = approval2List[0].id;

    const updateHoldsLock = createDeferred<void>();
    const allowUpdateCommit = createDeferred<void>();
    const approvalAboutToLockTask = createDeferred<void>();

    const auditSpy3B = vi
      .spyOn(auditLogger, 'recordTaskActivity')
      .mockImplementation(async (tx, input) => {
        if (input.action === AuditAction.DETAILS_UPDATED && input.taskId === task2Id) {
          updateHoldsLock.resolve();
          await allowUpdateCommit.promise;
        }
        return persistTaskActivityInTx(tx, input);
      });

    const origTx3B = prisma.$transaction.bind(prisma);
    let txCall3B = 0;
    const txSpy3B = vi
      .spyOn(prisma, '$transaction')
      .mockImplementation((async (fn: unknown, opts?: unknown) => {
        if (typeof fn !== 'function') {
          return origTx3B(fn as never, opts as never);
        }
        const callNum = ++txCall3B;
        return origTx3B(async (tx) => {
          if (callNum === 2) {
            // Second transaction is processApprovalDecision right before Task FOR UPDATE
            const proxied = wrapTxForBarrier(tx, {
              beforeQueryRaw: async () => {
                approvalAboutToLockTask.resolve();
              },
            });
            return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(proxied);
          }
          return (fn as (t: Prisma.TransactionClient) => Promise<unknown>)(tx);
        }, opts as never);
      }) as typeof prisma.$transaction);

    try {
      const updateFirstPromise = request(app)
        .put(`/api/v1/tasks/${task2Id}`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ version: 2, actualHours: 7 })
        .then((res) => res);

      await updateHoldsLock.promise;

      const approvalSecondPromise = request(app)
        .put(`/api/v1/approvals/${approval2Id}/decision`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ decision: ApprovalStatus.APPROVED, comments: 'Waited for update lock' })
        .then((res) => res);

      await approvalAboutToLockTask.promise;
      allowUpdateCommit.resolve();

      const [updateFirstRes, approvalSecondRes] = await Promise.all([
        updateFirstPromise,
        approvalSecondPromise,
      ]);
      expect(updateFirstRes.status).toBe(200);
      expect(approvalSecondRes.status).toBe(200);
    } finally {
      allowUpdateCommit.resolve();
      txSpy3B.mockRestore();
      auditSpy3B.mockRestore();
    }

    const task2Final = await prisma.task.findUnique({ where: { id: task2Id } });
    expect(task2Final?.actualHours).toBe(7);
    expect(task2Final?.status).toBe(TaskStatus.COMPLETED);
    expect(task2Final?.version).toBe(4);
    const approval2Final = await prisma.approval.findUnique({ where: { id: approval2Id } });
    expect(approval2Final?.status).toBe(ApprovalStatus.APPROVED);
  }, 30000);

  it('rejects attendance mass assignment and enforces clean multi-session check-in/check-out lifecycle', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'AttP5');
    const emp = await inviteAndAcceptUser(app, org.adminToken, `att-emp-${tag}@example.com`, UserRole.EMPLOYEE);

    expect(
      (
        await request(app)
          .post('/api/v1/attendance/check-in')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ checkInAt: '2020-01-01T00:00:00.000Z' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post('/api/v1/attendance/check-out')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ durationMinutes: 999 })
      ).status
    ).toBe(400);

    expect(
      (await request(app).post('/api/v1/attendance/check-in').set('Authorization', `Bearer ${emp.token}`).send({ timezone: 'UTC' })).status
    ).toBe(201);
    expect(
      (await request(app).post('/api/v1/attendance/check-out').set('Authorization', `Bearer ${emp.token}`).send({})).status
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/attendance/check-in').set('Authorization', `Bearer ${emp.token}`).send({ timezone: 'UTC' })).status
    ).toBe(201);
    expect(
      (await request(app).post('/api/v1/attendance/check-out').set('Authorization', `Bearer ${emp.token}`).send({})).status
    ).toBe(200);

    const todayRes = await request(app)
      .get('/api/v1/attendance/today')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.data.isCheckedIn).toBe(false);
    expect(todayRes.body.data.sessions).toHaveLength(2);
  }, 20000);

  it('enforces file upload size, MIME/extension/magic-byte validation, download byte integrity, and authorization over HTTP', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'UpP5');
    const emp1 = await inviteAndAcceptUser(app, org.adminToken, `up-emp1-${tag}@example.com`, UserRole.EMPLOYEE);
    const emp2 = await inviteAndAcceptUser(app, org.adminToken, `up-emp2-${tag}@example.com`, UserRole.EMPLOYEE);

    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Upload Flow ${tag}`, stages: [{ name: 'Open', orderIndex: 1, isInitial: true }] });
    const wfId = wfRes.body.data.workflow.id as string;

    const t1Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Upload Task 1 ${tag}`, workflowId: wfId, assigneeId: emp1.id });
    const t2Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Upload Task 2 ${tag}`, workflowId: wfId, assigneeId: emp2.id });
    const task1Id = t1Res.body.data.task.id as string;
    const task2Id = t2Res.body.data.task.id as string;

    // 1. Oversized file (> 5 MB) rejected with 413
    const oversized = Buffer.alloc(MAX_ATTACHMENT_SIZE_BYTES + 1, 0x41);
    const oversizeRes = await request(app)
      .post(`/api/v1/tasks/${task1Id}/attachments`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .attach('file', oversized, { filename: 'huge.txt', contentType: 'text/plain' });
    expect(oversizeRes.status).toBe(413);

    // 2. Empty (0-byte) and missing file rejected with 400
    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .attach('file', Buffer.alloc(0), { filename: 'empty.txt', contentType: 'text/plain' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
      ).status
    ).toBe(400);

    // 3. Extension mismatch (PNG bytes named .jpg) & declared MIME mismatch (PNG bytes declared as application/pdf)
    const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .attach('file', pngBytes, { filename: 'mismatch.jpg', contentType: 'image/png' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .attach('file', pngBytes, { filename: 'mismatch.png', contentType: 'application/pdf' })
      ).status
    ).toBe(400);

    // 4. Disallowed HTML/executable file rejected with 400
    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .attach('file', Buffer.from('<script>alert(1)</script>'), {
            filename: 'xss.html',
            contentType: 'text/html',
          })
      ).status
    ).toBe(400);

    // 5. Valid JPEG, PDF, and TXT uploads + download security headers & exact byte integrity
    const jpgBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const pdfBytes = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n', 'utf8');
    const txtBytes = Buffer.from('Valid UTF-8 task note\nLine 2', 'utf8');

    const jpgUp = await request(app)
      .post(`/api/v1/tasks/${task1Id}/attachments`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .attach('file', jpgBytes, { filename: 'photo.jpg', contentType: 'image/jpeg' });
    expect(jpgUp.status).toBe(201);
    const jpgAttId = jpgUp.body.data.attachment.id as string;

    const pdfUp = await request(app)
      .post(`/api/v1/tasks/${task1Id}/attachments`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .attach('file', pdfBytes, { filename: 'spec.pdf', contentType: 'application/pdf' });
    expect(pdfUp.status).toBe(201);
    const pdfAttId = pdfUp.body.data.attachment.id as string;

    const txtUp = await request(app)
      .post(`/api/v1/tasks/${task1Id}/attachments`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .attach('file', txtBytes, { filename: 'notes.txt', contentType: 'text/plain' });
    expect(txtUp.status).toBe(201);
    const txtAttId = txtUp.body.data.attachment.id as string;

    const dlJpg = await request(app)
      .get(`/api/v1/tasks/${task1Id}/attachments/${jpgAttId}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(dlJpg.status).toBe(200);
    expect(dlJpg.headers['content-type']).toContain('image/jpeg');
    expect(dlJpg.headers['x-content-type-options']).toBe('nosniff');
    expect(dlJpg.headers['content-disposition']).toContain('attachment');
    expect(Buffer.isBuffer(dlJpg.body)).toBe(true);
    expect((dlJpg.body as Buffer).equals(jpgBytes)).toBe(true);

    const dlPdf = await request(app)
      .get(`/api/v1/tasks/${task1Id}/attachments/${pdfAttId}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(dlPdf.status).toBe(200);
    expect(dlPdf.headers['content-type']).toContain('application/pdf');
    expect(dlPdf.headers['x-content-type-options']).toBe('nosniff');
    expect(dlPdf.headers['content-disposition']).toContain('attachment');
    expect(Buffer.isBuffer(dlPdf.body)).toBe(true);
    expect((dlPdf.body as Buffer).equals(pdfBytes)).toBe(true);

    const dlTxt = await request(app)
      .get(`/api/v1/tasks/${task1Id}/attachments/${txtAttId}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(dlTxt.status).toBe(200);
    expect(dlTxt.headers['content-type']).toContain('text/plain');
    expect(dlTxt.headers['x-content-type-options']).toBe('nosniff');
    expect(dlTxt.headers['content-disposition']).toContain('attachment');
    expect(Buffer.from(dlTxt.text, 'utf8').equals(txtBytes)).toBe(true);

    // 6. Cross-task attachment lookup denied even for emp2 who owns task2
    expect(
      (
        await request(app)
          .get(`/api/v1/tasks/${task2Id}/attachments/${txtAttId}`)
          .set('Authorization', `Bearer ${emp2.token}`)
      ).status
    ).toBe(404);
  }, 25000);

  it('persists notifications directly in MySQL across business events and isolates notifications and push tokens per user and organization', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const orgA = await registerOrgAndAdmin(app, 'NotifA');
    const orgB = await registerOrgAndAdmin(app, 'NotifB');

    const mgr = await inviteAndAcceptUser(app, orgA.adminToken, `na-mgr-${tag}@example.com`, UserRole.MANAGER);
    const emp1 = await inviteAndAcceptUser(app, orgA.adminToken, `na-emp1-${tag}@example.com`, UserRole.EMPLOYEE);
    const emp2 = await inviteAndAcceptUser(app, orgA.adminToken, `na-emp2-${tag}@example.com`, UserRole.EMPLOYEE);

    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Notif Flow ${tag}`,
        stages: [
          { name: 'Todo', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Gate', orderIndex: 2, isFinal: true, requiresApproval: true },
        ],
      });
    const wfId = wfRes.body.data.workflow.id as string;
    const gateStageId = wfRes.body.data.workflow.stages[1].id as string;

    // 1. Task assigned -> TASK_ASSIGNED
    const createTaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `Notify Task ${tag}`, workflowId: wfId, assigneeId: emp1.id });
    expect(createTaskRes.status).toBe(201);
    const taskId = createTaskRes.body.data.task.id as string;

    // 2. Enter approval-gated stage -> APPROVAL_REQUESTED
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${taskId}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 1, currentStageId: gateStageId })
      ).status
    ).toBe(200);

    // 3. Report & resolve blocker -> ISSUE_REPORTED & ISSUE_RESOLVED
    const issueRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/issues`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ title: 'Notif Blocker', description: 'Verify persistent notifications' });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.data.issue.id as string;

    expect(
      (
        await request(app)
          .put(`/api/v1/issues/${issueId}/resolve`)
          .set('Authorization', `Bearer ${mgr.token}`)
          .send({ resolutionDetails: 'Unblocked' })
      ).status
    ).toBe(200);

    // 4. Approve task -> APPROVAL_ACTIONED
    const approvalsRes = await request(app)
      .get('/api/v1/approvals')
      .query({ taskId, status: ApprovalStatus.PENDING })
      .set('Authorization', `Bearer ${mgr.token}`);
    const approvalId = approvalsRes.body.data.items[0].id as string;

    expect(
      (
        await request(app)
          .put(`/api/v1/approvals/${approvalId}/decision`)
          .set('Authorization', `Bearer ${mgr.token}`)
          .send({ decision: ApprovalStatus.APPROVED })
      ).status
    ).toBe(200);

    // Verify persisted MySQL Notification rows directly via Prisma
    const emp1DbNotifs = await prisma.notification.findMany({
      where: { organizationId: orgA.orgId, userId: emp1.id },
      orderBy: { createdAt: 'asc' },
    });
    expect(emp1DbNotifs.length).toBeGreaterThanOrEqual(3);

    const emp1TaskAssigned = emp1DbNotifs.find((n) => n.type === NotificationType.TASK_ASSIGNED);
    const emp1IssueResolved = emp1DbNotifs.find((n) => n.type === NotificationType.ISSUE_RESOLVED);
    const emp1ApprovalActioned = emp1DbNotifs.find(
      (n) => n.type === NotificationType.APPROVAL_ACTIONED
    );

    expect(emp1TaskAssigned).toMatchObject({
      organizationId: orgA.orgId,
      userId: emp1.id,
      entityType: 'Task',
      entityId: taskId,
      isRead: false,
      readAt: null,
    });
    expect([PushStatus.PENDING, PushStatus.SKIPPED]).toContain(emp1TaskAssigned?.pushStatus);

    expect(emp1IssueResolved).toMatchObject({
      organizationId: orgA.orgId,
      userId: emp1.id,
      entityType: 'Issue',
      entityId: issueId,
      isRead: false,
      readAt: null,
    });

    expect(emp1ApprovalActioned).toMatchObject({
      organizationId: orgA.orgId,
      userId: emp1.id,
      entityType: 'Approval',
      entityId: approvalId,
      isRead: false,
      readAt: null,
    });

    const mgrDbNotifs = await prisma.notification.findMany({
      where: { organizationId: orgA.orgId, userId: mgr.id },
    });
    const mgrApprovalRequested = mgrDbNotifs.find(
      (n) => n.type === NotificationType.APPROVAL_REQUESTED
    );
    const mgrIssueReported = mgrDbNotifs.find((n) => n.type === NotificationType.ISSUE_REPORTED);
    expect(mgrApprovalRequested).toMatchObject({
      organizationId: orgA.orgId,
      userId: mgr.id,
      entityType: 'Approval',
      entityId: approvalId,
    });
    expect(mgrIssueReported).toMatchObject({
      organizationId: orgA.orgId,
      userId: mgr.id,
      entityType: 'Issue',
      entityId: issueId,
    });

    // Cross-user isolation inside same org + cross-org read/markRead isolation
    const emp1FirstNotifId = emp1DbNotifs[0].id;
    const emp2Notifs = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${emp2.token}`);
    expect(emp2Notifs.body.data.items).toHaveLength(0);
    expect((await request(app).patch(`/api/v1/notifications/${emp1FirstNotifId}/read`).set('Authorization', `Bearer ${emp2.token}`)).status).toBe(404);
    expect((await request(app).patch(`/api/v1/notifications/${emp1FirstNotifId}/read`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);

    // read-all updates persisted DB readAt/isRead for emp1 without modifying mgr's unread rows
    const mgrUnreadBefore = mgrDbNotifs.filter((n) => !n.isRead).length;
    expect(mgrUnreadBefore).toBeGreaterThanOrEqual(2);

    const readAllEmp1 = await request(app)
      .patch('/api/v1/notifications/read-all')
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(readAllEmp1.status).toBe(200);

    const emp1DbAfterReadAll = await prisma.notification.findMany({
      where: { organizationId: orgA.orgId, userId: emp1.id },
    });
    expect(emp1DbAfterReadAll.every((n) => n.isRead && n.readAt instanceof Date)).toBe(true);

    const mgrDbAfterEmp1ReadAll = await prisma.notification.count({
      where: { organizationId: orgA.orgId, userId: mgr.id, isRead: false },
    });
    expect(mgrDbAfterEmp1ReadAll).toBe(mgrUnreadBefore);

    // Same-organization cross-user DELETE /notifications/push-token isolation
    const emp1PushToken = `fcm-same-org-${tag}-0123456789`;
    expect(
      (
        await request(app)
          .post('/api/v1/notifications/push-token')
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ platform: 'ANDROID', token: emp1PushToken })
      ).status
    ).toBe(201);

    const emp2DeletePushRes = await request(app)
      .delete('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${emp2.token}`)
      .send({ token: emp1PushToken });
    expect(emp2DeletePushRes.status).toBe(200);
    expect(emp2DeletePushRes.body.data.removed).toBe(false);

    const persistedToken = await prisma.pushDeviceToken.findUnique({
      where: { token: emp1PushToken },
    });
    expect(persistedToken).not.toBeNull();
    expect(persistedToken?.userId).toBe(emp1.id);
    expect(persistedToken?.organizationId).toBe(orgA.orgId);
  }, 25000);
});
