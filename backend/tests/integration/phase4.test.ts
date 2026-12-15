import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { ApprovalStatus, IssueStatus, TaskStatus, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { authMailer } from '../../src/modules/auth/auth.mailer';

const createdOrganizationIds: string[] = [];

function uniqueTag(): string {
  return crypto.randomBytes(5).toString('hex');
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

    for (const orgId of createdOrganizationIds) {
      const orgUploadDir = path.resolve(process.cwd(), 'storage', 'attachments', orgId);
      await fs.rm(orgUploadDir, { recursive: true, force: true });
    }
  }
  await prisma.$disconnect();
});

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
  role: UserRole,
  departmentId?: string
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
      .send({ email, role, ...(departmentId ? { departmentId } : {}) });
    expect(inviteRes.status).toBe(201);
    expect(capturedInviteToken.length).toBeGreaterThanOrEqual(32);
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
    refreshToken: acceptRes.body.data.refreshToken as string,
    email,
  };
}

describe('Phase 4 Core Backend APIs Integration Tests', () => {
  it('enforces user management RBAC, role-change tokenVersion revocation, deactivation, and cross-org isolation', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const orgA = await registerOrgAndAdmin(app, 'OrgA');
    const orgB = await registerOrgAndAdmin(app, 'OrgB');

    const emp = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `emp-${tag}@example.com`,
      UserRole.EMPLOYEE
    );

    // EMPLOYEE cannot list users, invite, update role, or deactivate
    expect(
      (await request(app).get('/api/v1/users').set('Authorization', `Bearer ${emp.token}`)).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .post('/api/v1/users/invite')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ email: `x-${tag}@example.com`, role: UserRole.EMPLOYEE })
      ).status
    ).toBe(403);

    // Cross-tenant IDOR: OrgB admin cannot inspect OrgA user
    expect(
      (
        await request(app)
          .get(`/api/v1/users/${emp.id}`)
          .set('Authorization', `Bearer ${orgB.adminToken}`)
      ).status
    ).toBe(404);

    // Role change increments tokenVersion and revokes refresh token
    const promoteRes = await request(app)
      .put(`/api/v1/users/${emp.id}`)
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({ role: UserRole.MANAGER });
    expect(promoteRes.status).toBe(200);
    expect(promoteRes.body.data.user.role).toBe(UserRole.MANAGER);

    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${emp.token}`)).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/auth/refresh').send({ refreshToken: emp.refreshToken })).status
    ).toBe(401);

    // Admin self-deactivation blocked; deactivating emp succeeds
    expect(
      (
        await request(app)
          .patch(`/api/v1/users/${orgA.adminId}/status`)
          .set('Authorization', `Bearer ${orgA.adminToken}`)
          .send({ isActive: false })
      ).status
    ).toBe(400);

    const deactivateRes = await request(app)
      .patch(`/api/v1/users/${emp.id}/status`)
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({ isActive: false });
    expect(deactivateRes.status).toBe(200);
    expect(deactivateRes.body.data.user.isActive).toBe(false);
  }, 15000);

  it('runs complete workflow, task RBAC/optimistic locking, AND-composed search, approval concurrency, issue blocking, and private attachments', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const orgA = await registerOrgAndAdmin(app, 'FlowA');
    const orgB = await registerOrgAndAdmin(app, 'FlowB');

    const deptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({ name: `Operations ${tag}`, code: 'OPS' });
    expect(deptRes.status).toBe(201);
    const departmentId = deptRes.body.data.department.id as string;

    const mgr = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `mgr-${tag}@example.com`,
      UserRole.MANAGER,
      departmentId
    );
    const emp1 = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `emp1-${tag}@example.com`,
      UserRole.EMPLOYEE,
      departmentId
    );
    const emp2 = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `emp2-${tag}@example.com`,
      UserRole.EMPLOYEE,
      departmentId
    );

    // Project CRUD
    const projectRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Mobile Rollout ${tag}`,
        departmentId,
        managerId: mgr.id,
        deadline: new Date(Date.now() + 7 * 86_400_000).toISOString(),
      });
    expect(projectRes.status).toBe(201);
    const projectId = projectRes.body.data.project.id as string;

    // Workflow with approval gate + reorder
    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Delivery Flow ${tag}`,
        departmentId,
        stages: [
          { name: 'Backlog', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'QA Review', orderIndex: 2, requiresApproval: true },
          { name: 'Done', orderIndex: 3, isFinal: true, requiresApproval: false },
        ],
      });
    expect(wfRes.status).toBe(201);
    const workflowId = wfRes.body.data.workflow.id as string;
    const stages = wfRes.body.data.workflow.stages as Array<{ id: string; name: string }>;
    const stage1Id = stages[0].id;
    const stage2Id = stages[1].id;
    const stage3Id = stages[2].id;

    // Reorder and restore
    const reorderRes = await request(app)
      .put(`/api/v1/workflows/${workflowId}/stages/reorder`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ stageIds: [stage1Id, stage2Id, stage3Id] });
    expect(reorderRes.status).toBe(200);

    // MANAGER cannot delete workflow (ADMIN only)
    expect(
      (
        await request(app)
          .delete(`/api/v1/workflows/${workflowId}`)
          .set('Authorization', `Bearer ${mgr.token}`)
      ).status
    ).toBe(403);

    // Create 2 tasks: Alpha for emp1, Beta for emp2
    const task1Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        title: `SharedSearch Alpha ${tag}`,
        projectId,
        workflowId,
        assigneeId: emp1.id,
        dueDate: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      });
    expect(task1Res.status).toBe(201);
    const task1Id = task1Res.body.data.task.id as string;

    const task2Res = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        title: `SharedSearch Beta ${tag}`,
        projectId,
        workflowId,
        assigneeId: emp2.id,
      });
    expect(task2Res.status).toBe(201);

    // AND-composed search + ownership: emp1 searching ?search=SharedSearch sees ONLY task1
    const searchRes = await request(app)
      .get('/api/v1/tasks')
      .query({ search: 'SharedSearch' })
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.items).toHaveLength(1);
    expect(searchRes.body.data.items[0].id).toBe(task1Id);

    // emp1 cannot change priority or assigneeId
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${task1Id}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 1, priority: 'URGENT' })
      ).status
    ).toBe(403);

    // Stale version rejected with 409
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${task1Id}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 999, status: TaskStatus.IN_PROGRESS })
      ).status
    ).toBe(409);

    // emp1 moves task1 to approval-gated stage2 -> IN_REVIEW + PENDING Approval
    const moveRes = await request(app)
      .put(`/api/v1/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ version: 1, currentStageId: stage2Id });
    expect(moveRes.status).toBe(200);
    expect(moveRes.body.data.task.status).toBe(TaskStatus.IN_REVIEW);
    expect(moveRes.body.data.task.version).toBe(2);

    // emp1 cannot bypass approval gate by setting status: COMPLETED
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${task1Id}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 2, status: TaskStatus.COMPLETED })
      ).status
    ).toBe(403);

    // List approvals & test concurrent approval decision
    const approvalsRes = await request(app)
      .get('/api/v1/approvals')
      .query({ status: ApprovalStatus.PENDING, taskId: task1Id })
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(approvalsRes.status).toBe(200);
    expect(approvalsRes.body.data.items).toHaveLength(1);
    const approvalId = approvalsRes.body.data.items[0].id as string;

    const [decA, decB] = await Promise.all([
      request(app)
        .put(`/api/v1/approvals/${approvalId}/decision`)
        .set('Authorization', `Bearer ${mgr.token}`)
        .send({ decision: ApprovalStatus.APPROVED, comments: 'Looks good' }),
      request(app)
        .put(`/api/v1/approvals/${approvalId}/decision`)
        .set('Authorization', `Bearer ${orgA.adminToken}`)
        .send({ decision: ApprovalStatus.REJECTED, comments: 'Too late' }),
    ]);
    expect([decA.status, decB.status].sort((a, b) => a - b)).toEqual([200, 409]);

    // Report blocker issue -> task becomes BLOCKED; only MANAGER/ADMIN can resolve
    const issueRes = await request(app)
      .post(`/api/v1/tasks/${task1Id}/issues`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ title: 'API Dependency Down', description: 'Upstream staging timeout' });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.data.issue.id as string;

    const taskBlockedCheck = await request(app)
      .get(`/api/v1/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(taskBlockedCheck.body.data.task.status).toBe(TaskStatus.BLOCKED);

    expect(
      (
        await request(app)
          .put(`/api/v1/issues/${issueId}/resolve`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ resolutionDetails: 'Trying to self-resolve' })
      ).status
    ).toBe(403);

    const resolveRes = await request(app)
      .put(`/api/v1/issues/${issueId}/resolve`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ resolutionDetails: 'Upstream restored', status: IssueStatus.RESOLVED });
    expect(resolveRes.status).toBe(200);

    const taskUnblockedCheck = await request(app)
      .get(`/api/v1/tasks/${task1Id}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(taskUnblockedCheck.body.data.task.status).toBe(TaskStatus.IN_PROGRESS);

    // Attachment upload (PNG magic bytes) + authorized download + cross-tenant/ownership denial + spoofed upload rejection
    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01]);
    const uploadRes = await request(app)
      .post(`/api/v1/tasks/${task1Id}/attachments`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .attach('file', validPng, { filename: 'proof.png', contentType: 'image/png' });
    expect(uploadRes.status).toBe(201);
    const attId = uploadRes.body.data.attachment.id as string;

    const dlRes = await request(app)
      .get(`/api/v1/tasks/${task1Id}/attachments/${attId}`)
      .set('Authorization', `Bearer ${emp1.token}`);
    expect(dlRes.status).toBe(200);
    expect(dlRes.headers['x-content-type-options']).toBe('nosniff');
    expect(dlRes.headers['content-disposition']).toContain('attachment');

    // Unassigned emp2 and cross-org OrgB admin cannot download
    expect(
      (
        await request(app)
          .get(`/api/v1/tasks/${task1Id}/attachments/${attId}`)
          .set('Authorization', `Bearer ${emp2.token}`)
      ).status
    ).toBe(403);
    expect(
      (
        await request(app)
          .get(`/api/v1/tasks/${task1Id}/attachments/${attId}`)
          .set('Authorization', `Bearer ${orgB.adminToken}`)
      ).status
    ).toBe(404);

    // Spoofed PNG upload rejected
    const fakePng = Buffer.from('not-a-real-png');
    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${task1Id}/attachments`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .attach('file', fakePng, { filename: 'fake.png', contentType: 'image/png' })
      ).status
    ).toBe(400);

    // Soft-deactivate workflow because tasks reference it
    const deleteWfRes = await request(app)
      .delete(`/api/v1/workflows/${workflowId}`)
      .set('Authorization', `Bearer ${orgA.adminToken}`);
    expect(deleteWfRes.status).toBe(200);
    expect(deleteWfRes.body.data.softDeactivated).toBe(true);
    expect(deleteWfRes.body.data.workflow.isActive).toBe(false);
  }, 25000);

  it('prevents approval-gate stage skipping/escaping, duplicate pending approvals, and approving blocked tasks; restores IN_REVIEW on unblock', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'Gate');
    const mgr = await inviteAndAcceptUser(
      app,
      org.adminToken,
      `gate-mgr-${tag}@example.com`,
      UserRole.MANAGER
    );
    const emp = await inviteAndAcceptUser(
      app,
      org.adminToken,
      `gate-emp-${tag}@example.com`,
      UserRole.EMPLOYEE
    );

    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Gated Flow ${tag}`,
        stages: [
          { name: 'Draft', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Approval Gate', orderIndex: 2, requiresApproval: true },
          { name: 'Completed', orderIndex: 3, isFinal: true, requiresApproval: false },
        ],
      });
    expect(wfRes.status).toBe(201);
    const workflowId = wfRes.body.data.workflow.id as string;
    const stages = wfRes.body.data.workflow.stages as Array<{ id: string }>;
    const stage1Id = stages[0].id;
    const stage2Id = stages[1].id;
    const stage3Id = stages[2].id;

    // EMPLOYEE cannot create a task bypassing the initial stage
    const bypassCreateRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        title: `Skip Create ${tag}`,
        workflowId,
        currentStageId: stage3Id,
        assigneeId: emp.id,
      });
    expect(bypassCreateRes.status).toBe(403);

    // Valid task creation at stage1
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        title: `Gated Task ${tag}`,
        workflowId,
        assigneeId: emp.id,
      });
    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data.task.id as string;

    // EMPLOYEE cannot skip stage2 directly to stage3 COMPLETED
    const skipStageRes = await request(app)
      .put(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ version: 1, currentStageId: stage3Id, status: TaskStatus.COMPLETED });
    expect(skipStageRes.status).toBe(403);

    // Move to approval gate stage2 -> IN_REVIEW + PENDING Approval
    const enterGateRes = await request(app)
      .put(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ version: 1, currentStageId: stage2Id });
    expect(enterGateRes.status).toBe(200);
    expect(enterGateRes.body.data.task.status).toBe(TaskStatus.IN_REVIEW);

    // EMPLOYEE cannot leave stage2 while PENDING approval exists (neither forward nor backward)
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${taskId}`)
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ version: 2, currentStageId: stage3Id, status: TaskStatus.COMPLETED })
      ).status
    ).toBe(403);

    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${taskId}`)
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ version: 2, currentStageId: stage1Id })
      ).status
    ).toBe(403);

    // Report blocker issue while IN_REVIEW -> task becomes BLOCKED
    const issueRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/issues`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ title: 'Blocked during review', description: 'Needs compliance sign-off' });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.data.issue.id as string;

    const pendingApprovals = await request(app)
      .get('/api/v1/approvals')
      .query({ taskId, status: ApprovalStatus.PENDING })
      .set('Authorization', `Bearer ${mgr.token}`);
    expect(pendingApprovals.status).toBe(200);
    expect(pendingApprovals.body.data.items).toHaveLength(1);
    const approvalId = pendingApprovals.body.data.items[0].id as string;

    // Manager CANNOT approve a BLOCKED task while open blocker exists
    const approveBlockedRes = await request(app)
      .put(`/api/v1/approvals/${approvalId}/decision`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ decision: ApprovalStatus.APPROVED });
    expect(approveBlockedRes.status).toBe(409);

    // Resolving the blocker restores task status to IN_REVIEW (not IN_PROGRESS) because PENDING approval exists
    const resolveRes = await request(app)
      .put(`/api/v1/issues/${issueId}/resolve`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ resolutionDetails: 'Compliance confirmed' });
    expect(resolveRes.status).toBe(200);

    const afterResolveTask = await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(afterResolveTask.body.data.task.status).toBe(TaskStatus.IN_REVIEW);

    // Now manager approves -> succeeds and EMPLOYEE can advance to stage3 COMPLETED
    const approveRes = await request(app)
      .put(`/api/v1/approvals/${approvalId}/decision`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ decision: ApprovalStatus.APPROVED });
    expect(approveRes.status).toBe(200);

    const refreshedTask = await request(app)
      .get(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${emp.token}`);
    const latestVersion = refreshedTask.body.data.task.version as number;

    const completeRes = await request(app)
      .put(`/api/v1/tasks/${taskId}`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ version: latestVersion, currentStageId: stage3Id, status: TaskStatus.COMPLETED });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.data.task.status).toBe(TaskStatus.COMPLETED);

    // Manager explicit override from a PENDING approval stage supersedes the pending approval and logs audit remarks
    const overrideTaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `Override Task ${tag}`, workflowId, assigneeId: emp.id });
    const overrideTaskId = overrideTaskRes.body.data.task.id as string;

    await request(app)
      .put(`/api/v1/tasks/${overrideTaskId}`)
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ version: 1, currentStageId: stage2Id });

    const mgrOverrideRes = await request(app)
      .put(`/api/v1/tasks/${overrideTaskId}`)
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ version: 2, currentStageId: stage3Id, status: TaskStatus.COMPLETED });
    expect(mgrOverrideRes.status).toBe(200);

    const remainingPending = await prisma.approval.count({
      where: { taskId: overrideTaskId, status: ApprovalStatus.PENDING },
    });
    expect(remainingPending).toBe(0);

    const overrideAudit = await prisma.taskActivityLog.findFirst({
      where: { taskId: overrideTaskId, remarks: { contains: 'override' } },
    });
    expect(overrideAudit).not.toBeNull();
  }, 25000);

  it('prevents concurrent attendance double check-in/check-out, enforces push-token ownership, and cleans up attachment files on task deletion', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const orgA = await registerOrgAndAdmin(app, 'RemA');
    const orgB = await registerOrgAndAdmin(app, 'RemB');
    const empA = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `rem-emp-${tag}@example.com`,
      UserRole.EMPLOYEE
    );

    // Concurrent attendance check-in -> strictly 1 succeeds (201) and 1 fails (409)
    const [ci1, ci2] = await Promise.all([
      request(app)
        .post('/api/v1/attendance/check-in')
        .set('Authorization', `Bearer ${empA.token}`)
        .send({}),
      request(app)
        .post('/api/v1/attendance/check-in')
        .set('Authorization', `Bearer ${empA.token}`)
        .send({}),
    ]);
    expect([ci1.status, ci2.status].sort((a, b) => a - b)).toEqual([201, 409]);

    const openCount = await prisma.attendanceSession.count({
      where: { userId: empA.id, checkOutAt: null },
    });
    expect(openCount).toBe(1);

    // Concurrent attendance check-out -> strictly 1 succeeds (200) and 1 fails (400/409)
    const [co1, co2] = await Promise.all([
      request(app)
        .post('/api/v1/attendance/check-out')
        .set('Authorization', `Bearer ${empA.token}`)
        .send({}),
      request(app)
        .post('/api/v1/attendance/check-out')
        .set('Authorization', `Bearer ${empA.token}`)
        .send({}),
    ]);
    const coStatuses = [co1.status, co2.status].sort((a, b) => a - b);
    expect(coStatuses[0]).toBe(200);
    expect([400, 409]).toContain(coStatuses[1]);

    // Push-token ownership protection + logout cleanup
    const sharedDeviceToken = `fcm-shared-${tag}-0123456789`;
    const regPushA = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${empA.token}`)
      .send({ platform: 'ANDROID', token: sharedDeviceToken });
    expect(regPushA.status).toBe(201);

    const hijackPushB = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${orgB.adminToken}`)
      .send({ platform: 'ANDROID', token: sharedDeviceToken });
    expect(hijackPushB.status).toBe(409);

    // Logout with pushToken releases ownership so another user can register legitimately
    const logoutA = await request(app).post('/api/v1/auth/logout').send({
      refreshToken: empA.refreshToken,
      pushToken: sharedDeviceToken,
    });
    expect(logoutA.status).toBe(200);

    const regPushB = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${orgB.adminToken}`)
      .send({ platform: 'ANDROID', token: sharedDeviceToken });
    expect(regPushB.status).toBe(201);

    // Unsafe URLs, invalid calendar ranges, strict query params, and multiple initial workflow stages rejected
    expect(
      (
        await request(app)
          .put('/api/v1/settings/profile')
          .set('Authorization', `Bearer ${orgA.adminToken}`)
          .send({ avatarUrl: 'javascript:alert(1)' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .put('/api/v1/settings/org')
          .set('Authorization', `Bearer ${orgA.adminToken}`)
          .send({ logoUrl: 'data:text/html,<script>' })
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events')
          .query({ startDate: '2026-12-20', endDate: '2026-12-10' })
          .set('Authorization', `Bearer ${orgA.adminToken}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/calendar/events')
          .query({ startDate: '2026-01-01', endDate: '2026-12-31' })
          .set('Authorization', `Bearer ${orgA.adminToken}`)
      ).status
    ).toBe(400);

    expect(
      (
        await request(app)
          .get('/api/v1/tasks')
          .query({ unexpectedParam: 'abc' })
          .set('Authorization', `Bearer ${orgA.adminToken}`)
      ).status
    ).toBe(400);

    // Delete task removes private attachment files from disk
    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({
        name: `Cleanup Flow ${tag}`,
        stages: [{ name: 'Open', orderIndex: 1, isInitial: true }],
      });
    const wfId = wfRes.body.data.workflow.id as string;

    expect(
      (
        await request(app)
          .put(`/api/v1/workflows/${wfId}`)
          .set('Authorization', `Bearer ${orgA.adminToken}`)
          .send({
            stages: [
              { name: 'A', orderIndex: 1, isInitial: true },
              { name: 'B', orderIndex: 2, isInitial: true },
            ],
          })
      ).status
    ).toBe(400);

    const tRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({ title: `Cleanup Task ${tag}`, workflowId: wfId });
    const tId = tRes.body.data.task.id as string;

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const attRes = await request(app)
      .post(`/api/v1/tasks/${tId}/attachments`)
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .attach('file', validPng, { filename: 'cleanup.png', contentType: 'image/png' });
    expect(attRes.status).toBe(201);
    const storageKey = attRes.body.data.attachment.storageKey as string;
    const diskPath = path.resolve(process.cwd(), 'storage', 'attachments', storageKey);

    await expect(fs.access(diskPath)).resolves.toBeUndefined();

    const delTaskRes = await request(app)
      .delete(`/api/v1/tasks/${tId}`)
      .set('Authorization', `Bearer ${orgA.adminToken}`);
    expect(delTaskRes.status).toBe(200);

    await expect(fs.access(diskPath)).rejects.toThrow();
  }, 25000);

  it('covers attendance, notifications, analytics, calendar, audit logs, and settings endpoints', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'Ops');
    const emp = await inviteAndAcceptUser(
      app,
      org.adminToken,
      `ops-emp-${tag}@example.com`,
      UserRole.EMPLOYEE
    );

    // Attendance check-in / duplicate guard / check-out / invalid check-out
    const checkInRes = await request(app)
      .post('/api/v1/attendance/check-in')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ timezone: 'Asia/Kolkata', notes: 'Morning shift' });
    expect(checkInRes.status).toBe(201);

    expect(
      (
        await request(app)
          .post('/api/v1/attendance/check-in')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({})
      ).status
    ).toBe(409);

    const todayRes = await request(app)
      .get('/api/v1/attendance/today')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(todayRes.status).toBe(200);
    expect(todayRes.body.data.isCheckedIn).toBe(true);

    const checkOutRes = await request(app)
      .post('/api/v1/attendance/check-out')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ notes: 'Shift complete' });
    expect(checkOutRes.status).toBe(200);
    expect(typeof checkOutRes.body.data.session.durationMinutes).toBe('number');

    expect(
      (
        await request(app)
          .post('/api/v1/attendance/check-out')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({})
      ).status
    ).toBe(400);

    // Employee cannot query another user's attendance history
    expect(
      (
        await request(app)
          .get('/api/v1/attendance/history')
          .query({ userId: org.adminId })
          .set('Authorization', `Bearer ${emp.token}`)
      ).status
    ).toBe(403);

    // Notifications + push token
    const notif = await prisma.notification.create({
      data: {
        organizationId: org.orgId,
        userId: emp.id,
        type: 'SYSTEM',
        title: 'Welcome',
        message: 'Account ready',
      },
    });

    const listNotifRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(listNotifRes.status).toBe(200);
    expect(listNotifRes.body.data.unreadCount).toBe(1);

    const readRes = await request(app)
      .patch(`/api/v1/notifications/${notif.id}/read`)
      .set('Authorization', `Bearer ${emp.token}`);
    expect(readRes.status).toBe(200);
    expect(readRes.body.data.notification.isRead).toBe(true);

    const pushRes = await request(app)
      .post('/api/v1/notifications/push-token')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({ platform: 'ANDROID', token: `fcm-token-${tag}-0123456789` });
    expect(pushRes.status).toBe(201);

    // Analytics, Calendar & Audit
    const dashRes = await request(app)
      .get('/api/v1/analytics/dashboard')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(dashRes.status).toBe(200);

    expect(
      (
        await request(app)
          .get('/api/v1/analytics/reports')
          .set('Authorization', `Bearer ${emp.token}`)
      ).status
    ).toBe(403);

    const reportsRes = await request(app)
      .get('/api/v1/analytics/reports')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(reportsRes.status).toBe(200);

    const calRes = await request(app)
      .get('/api/v1/calendar/events')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(calRes.status).toBe(200);

    const adminAuditRes = await request(app)
      .get('/api/v1/audit')
      .set('Authorization', `Bearer ${org.adminToken}`);
    expect(adminAuditRes.status).toBe(200);
    expect(adminAuditRes.body.data.items.length).toBeGreaterThanOrEqual(1);

    const empAuditRes = await request(app)
      .get('/api/v1/audit')
      .set('Authorization', `Bearer ${emp.token}`);
    expect(empAuditRes.status).toBe(200);

    // Settings (profile, org RBAC, password change invalidating session)
    const updateProfileRes = await request(app)
      .put('/api/v1/settings/profile')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        firstName: 'UpdatedEmp',
        preferences: { theme: 'dark', pushNotifications: false },
      });
    expect(updateProfileRes.status).toBe(200);
    expect(updateProfileRes.body.data.profile.firstName).toBe('UpdatedEmp');
    expect(updateProfileRes.body.data.profile.preference.theme).toBe('dark');

    expect(
      (
        await request(app)
          .put('/api/v1/settings/org')
          .set('Authorization', `Bearer ${emp.token}`)
          .send({ name: 'Hijacked' })
      ).status
    ).toBe(403);

    const updateOrgRes = await request(app)
      .put('/api/v1/settings/org')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Renamed Org ${tag}`, timezone: 'Asia/Kolkata' });
    expect(updateOrgRes.status).toBe(200);

    const changePwdRes = await request(app)
      .put('/api/v1/settings/password')
      .set('Authorization', `Bearer ${emp.token}`)
      .send({
        currentPassword: 'MemberPass!2026',
        newPassword: 'UpdatedMember!2026',
      });
    expect(changePwdRes.status).toBe(200);

    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${emp.token}`)).status
    ).toBe(401);
  }, 25000);
});
