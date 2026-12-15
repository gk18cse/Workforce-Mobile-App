import 'dotenv/config';
import crypto from 'node:crypto';
import request from 'supertest';
import {
  ApprovalStatus,
  AuditAction,
  IssueStatus,
  Prisma,
  TaskStatus,
  UserRole,
} from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { authMailer } from '../../src/modules/auth/auth.mailer';
import * as auditLogger from '../../src/utils/auditLogger';
import { runWithDeadlockRetry } from '../../src/utils/transaction';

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

async function setupGatedTaskFixture(app: ReturnType<typeof createApp>, prefix: string) {
  const tag = uniqueTag();
  const orgRes = await request(app).post('/api/v1/auth/register-org').send({
    organizationName: `${prefix} Org ${tag}`,
    organizationSlug: `${prefix.toLowerCase()}-${tag}`,
    timezone: 'UTC',
    firstName: 'Admin',
    lastName: 'Owner',
    email: `${prefix.toLowerCase()}-admin-${tag}@example.com`,
    password: 'StrongPass!2026',
  });
  expect(orgRes.status).toBe(201);
  const orgId = orgRes.body.data.organization.id as string;
  const adminToken = orgRes.body.data.accessToken as string;
  createdOrganizationIds.push(orgId);

  const inviteAndAccept = async (role: UserRole) => {
    let token = '';
    const spy = vi.spyOn(authMailer, 'sendInvitation').mockImplementation(async (p) => {
      token = p.inviteToken;
    });
    const email = `${prefix.toLowerCase()}-${role.toLowerCase()}-${tag}@example.com`;
    try {
      const invRes = await request(app)
        .post('/api/v1/users/invite')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ email, role });
      expect(invRes.status).toBe(201);
    } finally {
      spy.mockRestore();
    }

    const accRes = await request(app).post('/api/v1/auth/accept-invite').send({
      token,
      firstName: role,
      lastName: 'User',
      password: 'MemberPass!2026',
    });
    expect(accRes.status).toBe(201);
    return {
      id: accRes.body.data.user.id as string,
      token: accRes.body.data.accessToken as string,
    };
  };

  const mgr = await inviteAndAccept(UserRole.MANAGER);
  const emp = await inviteAndAccept(UserRole.EMPLOYEE);

  const wfRes = await request(app)
    .post('/api/v1/workflows')
    .set('Authorization', `Bearer ${mgr.token}`)
    .send({
      name: `Race Flow ${tag}`,
      stages: [
        { name: 'Todo', orderIndex: 1, isInitial: true, requiresApproval: false },
        { name: 'Final Review', orderIndex: 2, isFinal: true, requiresApproval: true },
      ],
    });
  expect(wfRes.status).toBe(201);
  const workflowId = wfRes.body.data.workflow.id as string;
  const stages = wfRes.body.data.workflow.stages as Array<{ id: string }>;
  const stage2Id = stages[1].id;

  const taskRes = await request(app)
    .post('/api/v1/tasks')
    .set('Authorization', `Bearer ${emp.token}`)
    .send({
      title: `Race Task ${tag}`,
      workflowId,
      assigneeId: emp.id,
    });
  expect(taskRes.status).toBe(201);
  const taskId = taskRes.body.data.task.id as string;

  const enterReviewRes = await request(app)
    .put(`/api/v1/tasks/${taskId}`)
    .set('Authorization', `Bearer ${emp.token}`)
    .send({ version: 1, currentStageId: stage2Id });
  expect(enterReviewRes.status).toBe(200);
  expect(enterReviewRes.body.data.task.status).toBe(TaskStatus.IN_REVIEW);

  const pendingApprovalsRes = await request(app)
    .get('/api/v1/approvals')
    .query({ taskId, status: ApprovalStatus.PENDING })
    .set('Authorization', `Bearer ${mgr.token}`);
  expect(pendingApprovalsRes.status).toBe(200);
  expect(pendingApprovalsRes.body.data.items).toHaveLength(1);
  const approvalId = pendingApprovalsRes.body.data.items[0].id as string;

  return { orgId, adminToken, mgr, emp, workflowId, taskId, approvalId };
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Concurrent reportIssue vs processApprovalDecision — Real MySQL Race Tests', () => {
  it('Ordering A: reportIssue acquires Task lock first -> approval sees blocker, returns 409, and task remains BLOCKED', async () => {
    const app = createApp();
    const fixture = await setupGatedTaskFixture(app, 'OrderA');

    const issueLockedTask = createDeferred<void>();
    const allowIssueCommit = createDeferred<void>();

    // Barrier inside real MySQL transaction while reportIssue holds Task FOR UPDATE lock
    const spy = vi
      .spyOn(auditLogger, 'recordTaskActivity')
      .mockImplementation(async (tx, input) => {
        if (input.action === AuditAction.ISSUE_REPORTED && input.taskId === fixture.taskId) {
          issueLockedTask.resolve();
          await allowIssueCommit.promise;
        }
        return persistTaskActivityInTx(tx, input);
      });

    try {
      const reportPromise = request(app)
        .post(`/api/v1/tasks/${fixture.taskId}/issues`)
        .set('Authorization', `Bearer ${fixture.emp.token}`)
        .send({
          title: 'OrderA Blocker',
          description: 'Lock acquired by reportIssue first',
        })
        .then((res) => res);

      await issueLockedTask.promise;

      // Start concurrent approval while reportIssue holds Task FOR UPDATE in MySQL
      const approvalPromise = request(app)
        .put(`/api/v1/approvals/${fixture.approvalId}/decision`)
        .set('Authorization', `Bearer ${fixture.mgr.token}`)
        .send({ decision: ApprovalStatus.APPROVED, comments: 'Concurrent approval' })
        .then((res) => res);

      // Give approval transaction time to reach Task FOR UPDATE and block in MySQL InnoDB
      await new Promise((r) => setTimeout(r, 250));
      allowIssueCommit.resolve();

      const [issueRes, approvalRes] = await Promise.all([reportPromise, approvalPromise]);

      expect(issueRes.status).toBe(201);
      expect(approvalRes.status).toBe(409);

      const dbTask = await prisma.task.findUnique({ where: { id: fixture.taskId } });
      expect(dbTask?.status).toBe(TaskStatus.BLOCKED);

      const dbApproval = await prisma.approval.findUnique({ where: { id: fixture.approvalId } });
      expect(dbApproval?.status).toBe(ApprovalStatus.PENDING);

      const openIssues = await prisma.issue.findMany({
        where: { taskId: fixture.taskId, status: IssueStatus.OPEN },
      });
      expect(openIssues).toHaveLength(1);
    } finally {
      allowIssueCommit.resolve();
      spy.mockRestore();
    }
  }, 20000);

  it('Ordering B: processApprovalDecision acquires Task lock first -> approval commits, then reportIssue sets BLOCKED and retains OPEN issue', async () => {
    const app = createApp();
    const fixture = await setupGatedTaskFixture(app, 'OrderB');

    const approvalLockedTask = createDeferred<void>();
    const allowApprovalCommit = createDeferred<void>();

    // Barrier inside real MySQL transaction while processApprovalDecision holds Task FOR UPDATE lock
    const spy = vi
      .spyOn(auditLogger, 'recordTaskActivity')
      .mockImplementation(async (tx, input) => {
        if (input.action === AuditAction.APPROVAL_ACTIONED && input.taskId === fixture.taskId) {
          approvalLockedTask.resolve();
          await allowApprovalCommit.promise;
        }
        return persistTaskActivityInTx(tx, input);
      });

    try {
      const approvalPromise = request(app)
        .put(`/api/v1/approvals/${fixture.approvalId}/decision`)
        .set('Authorization', `Bearer ${fixture.mgr.token}`)
        .send({ decision: ApprovalStatus.APPROVED, comments: 'Lock acquired by approval first' })
        .then((res) => res);

      await approvalLockedTask.promise;

      // Start concurrent reportIssue while processApprovalDecision holds Task FOR UPDATE in MySQL
      const reportPromise = request(app)
        .post(`/api/v1/tasks/${fixture.taskId}/issues`)
        .set('Authorization', `Bearer ${fixture.emp.token}`)
        .send({
          title: 'OrderB Blocker',
          description: 'Blocker reported concurrently after approval lock',
        })
        .then((res) => res);

      await new Promise((r) => setTimeout(r, 250));
      allowApprovalCommit.resolve();

      const [approvalRes, issueRes] = await Promise.all([approvalPromise, reportPromise]);

      expect(approvalRes.status).toBe(200);
      expect(issueRes.status).toBe(201);

      const dbTask = await prisma.task.findUnique({ where: { id: fixture.taskId } });
      expect(dbTask?.status).toBe(TaskStatus.BLOCKED);
      expect(dbTask?.status).not.toBe(TaskStatus.APPROVED);
      expect(dbTask?.status).not.toBe(TaskStatus.COMPLETED);

      const dbApproval = await prisma.approval.findUnique({ where: { id: fixture.approvalId } });
      expect(dbApproval?.status).toBe(ApprovalStatus.APPROVED);

      const openIssues = await prisma.issue.findMany({
        where: { taskId: fixture.taskId, status: IssueStatus.OPEN },
      });
      expect(openIssues).toHaveLength(1);
    } finally {
      allowApprovalCommit.resolve();
      spy.mockRestore();
    }
  }, 20000);

  it('enforces sequential blocked-task 409, unblocked approval 200, cross-org task isolation, and duplicate-free deadlock retries', async () => {
    const app = createApp();
    const fixtureA = await setupGatedTaskFixture(app, 'SeqA');
    const fixtureB = await setupGatedTaskFixture(app, 'SeqB');

    // Cross-organization task/approval IDs cannot be locked or modified
    const crossOrgIssueRes = await request(app)
      .post(`/api/v1/tasks/${fixtureA.taskId}/issues`)
      .set('Authorization', `Bearer ${fixtureB.emp.token}`)
      .send({ title: 'Cross-org attack', description: 'Should fail 404' });
    expect(crossOrgIssueRes.status).toBe(404);

    const crossOrgApprovalRes = await request(app)
      .put(`/api/v1/approvals/${fixtureA.approvalId}/decision`)
      .set('Authorization', `Bearer ${fixtureB.mgr.token}`)
      .send({ decision: ApprovalStatus.APPROVED });
    expect(crossOrgApprovalRes.status).toBe(404);

    // Sequential approval without blockers succeeds
    const seqApproveOk = await request(app)
      .put(`/api/v1/approvals/${fixtureA.approvalId}/decision`)
      .set('Authorization', `Bearer ${fixtureA.mgr.token}`)
      .send({ decision: ApprovalStatus.APPROVED });
    expect(seqApproveOk.status).toBe(200);
    expect(seqApproveOk.body.data.approval.task.status).toBe(TaskStatus.COMPLETED);

    // Sequential approval with existing blocker returns 409
    const blockerRes = await request(app)
      .post(`/api/v1/tasks/${fixtureB.taskId}/issues`)
      .set('Authorization', `Bearer ${fixtureB.emp.token}`)
      .send({ title: 'Seq Blocker', description: 'Must block approval' });
    expect(blockerRes.status).toBe(201);

    const seqApproveBlocked = await request(app)
      .put(`/api/v1/approvals/${fixtureB.approvalId}/decision`)
      .set('Authorization', `Bearer ${fixtureB.mgr.token}`)
      .send({ decision: ApprovalStatus.APPROVED });
    expect(seqApproveBlocked.status).toBe(409);

    // Transient deadlock retry rolls back failed attempt in MySQL and commits exactly once on retry
    let attempts = 0;
    const retryResult = await runWithDeadlockRetry(async () => {
      attempts += 1;
      return prisma.$transaction(async (tx) => {
        const created = await tx.issue.create({
          data: {
            organizationId: fixtureB.orgId,
            taskId: fixtureB.taskId,
            reporterId: fixtureB.emp.id,
            title: 'Deadlock Retry Issue',
            description: 'Should exist exactly once',
            status: IssueStatus.OPEN,
          },
        });

        if (attempts === 1) {
          throw new Prisma.PrismaClientKnownRequestError(
            'Transaction failed due to a write conflict or a deadlock',
            { code: 'P2034', clientVersion: '6.19.3' }
          );
        }

        return created;
      });
    }, 3);

    expect(attempts).toBe(2);
    expect(retryResult.title).toBe('Deadlock Retry Issue');

    const retriedIssuesCount = await prisma.issue.count({
      where: { taskId: fixtureB.taskId, title: 'Deadlock Retry Issue' },
    });
    expect(retriedIssuesCount).toBe(1);
  }, 25000);
});
