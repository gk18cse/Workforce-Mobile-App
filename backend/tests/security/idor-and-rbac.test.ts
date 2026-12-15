import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { ApprovalStatus, UserRole } from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { authMailer } from '../../src/modules/auth/auth.mailer';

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
    orgName: res.body.data.organization.name as string,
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

describe('Phase 5 Security — Cross-Tenant IDOR & RBAC Permission Matrix', () => {
  it('blocks cross-tenant IDOR reads, mutations, deletions, and foreign-key bindings across all 13 org-scoped modules', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const orgA = await registerOrgAndAdmin(app, 'IdorA');
    const orgB = await registerOrgAndAdmin(app, 'IdorB');

    const deptARes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({ name: `Alpha Dept ${tag}`, code: 'ALP' });
    expect(deptARes.status).toBe(201);
    const deptAId = deptARes.body.data.department.id as string;

    const mgrA = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `idora-mgr-${tag}@example.com`,
      UserRole.MANAGER,
      deptAId
    );
    const empA = await inviteAndAcceptUser(
      app,
      orgA.adminToken,
      `idora-emp-${tag}@example.com`,
      UserRole.EMPLOYEE,
      deptAId
    );
    const mgrB = await inviteAndAcceptUser(
      app,
      orgB.adminToken,
      `idorb-mgr-${tag}@example.com`,
      UserRole.MANAGER
    );

    const projectARes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({
        name: `Alpha Project ${tag}`,
        departmentId: deptAId,
        managerId: mgrA.id,
        deadline: new Date(Date.now() + 5 * 86_400_000).toISOString(),
      });
    expect(projectARes.status).toBe(201);
    const projectAId = projectARes.body.data.project.id as string;

    const wfARes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({
        name: `Alpha Workflow ${tag}`,
        departmentId: deptAId,
        stages: [
          { name: 'Start', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Gate', orderIndex: 2, requiresApproval: true },
          { name: 'End', orderIndex: 3, isFinal: true, requiresApproval: false },
        ],
      });
    expect(wfARes.status).toBe(201);
    const wfAId = wfARes.body.data.workflow.id as string;
    const stagesA = wfARes.body.data.workflow.stages as Array<{ id: string }>;

    const dueDateIso = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const taskARes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${orgA.adminToken}`)
      .send({
        title: `SecretOrgA Task ${tag}`,
        projectId: projectAId,
        workflowId: wfAId,
        assigneeId: empA.id,
        dueDate: dueDateIso,
      });
    expect(taskARes.status).toBe(201);
    const taskAId = taskARes.body.data.task.id as string;

    // Trigger approval request & issue blocker & attachment & attendance & notification in Org A
    const reviewRes = await request(app)
      .put(`/api/v1/tasks/${taskAId}`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({ version: 1, currentStageId: stagesA[1].id });
    expect(reviewRes.status).toBe(200);

    const approvalListA = await request(app)
      .get('/api/v1/approvals')
      .query({ taskId: taskAId, status: ApprovalStatus.PENDING })
      .set('Authorization', `Bearer ${mgrA.token}`);
    expect(approvalListA.status).toBe(200);
    const approvalAId = approvalListA.body.data.items[0].id as string;

    const issueARes = await request(app)
      .post(`/api/v1/tasks/${taskAId}/issues`)
      .set('Authorization', `Bearer ${empA.token}`)
      .send({ title: `OrgA Issue ${tag}`, description: 'Cross-tenant probe target' });
    expect(issueARes.status).toBe(201);
    const issueAId = issueARes.body.data.issue.id as string;

    const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);
    const attARes = await request(app)
      .post(`/api/v1/tasks/${taskAId}/attachments`)
      .set('Authorization', `Bearer ${empA.token}`)
      .attach('file', validPng, { filename: 'secret.png', contentType: 'image/png' });
    expect(attARes.status).toBe(201);
    const attAId = attARes.body.data.attachment.id as string;

    expect(
      (await request(app).post('/api/v1/attendance/check-in').set('Authorization', `Bearer ${empA.token}`).send({})).status
    ).toBe(201);

    const empANotifsRes = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${empA.token}`);
    expect(empANotifsRes.status).toBe(200);
    expect(empANotifsRes.body.data.items.length).toBeGreaterThanOrEqual(1);
    const notifAId = empANotifsRes.body.data.items[0].id as string;

    const pushTokenA = `fcm-idora-${tag}-0123456789`;
    expect(
      (
        await request(app)
          .post('/api/v1/notifications/push-token')
          .set('Authorization', `Bearer ${empA.token}`)
          .send({ platform: 'ANDROID', token: pushTokenA })
      ).status
    ).toBe(201);

    // 1. Users IDOR + cross-org department invite
    const orgBUsers = await request(app).get('/api/v1/users').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBUsers.status).toBe(200);
    expect(orgBUsers.body.data.items.some((u: { id: string }) => u.id === empA.id || u.id === orgA.adminId)).toBe(false);

    expect((await request(app).get(`/api/v1/users/${empA.id}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/v1/users/${empA.id}`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ role: UserRole.MANAGER })).status).toBe(404);
    expect((await request(app).patch(`/api/v1/users/${empA.id}/status`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ isActive: false })).status).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/users/invite')
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({ email: `cross-dept-${tag}@example.com`, role: UserRole.EMPLOYEE, departmentId: deptAId })
      ).status
    ).toBe(404);

    // 2. Departments IDOR
    const orgBDepts = await request(app).get('/api/v1/departments').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBDepts.body.data.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/departments/${deptAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/v1/departments/${deptAId}`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ name: 'Hijack' })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/departments/${deptAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);

    // 3. Projects IDOR + cross-org FK binding
    const orgBProjects = await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBProjects.body.data.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/projects/${projectAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/v1/projects/${projectAId}`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ name: 'Hijack' })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/projects/${projectAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/projects')
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({ name: `CrossDept ${tag}`, departmentId: deptAId })
      ).status
    ).toBe(404);

    // 4. Workflows IDOR
    const orgBWfs = await request(app).get('/api/v1/workflows').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBWfs.body.data.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/workflows/${wfAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/v1/workflows/${wfAId}`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ name: 'Hijack' })).status).toBe(404);
    expect(
      (
        await request(app)
          .put(`/api/v1/workflows/${wfAId}/stages/reorder`)
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({ stageIds: stagesA.map((s) => s.id) })
      ).status
    ).toBe(404);
    expect((await request(app).delete(`/api/v1/workflows/${wfAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);

    // 5. Tasks + Attachments IDOR + cross-org workflow/project/assignee FK
    const orgBTasks = await request(app).get('/api/v1/tasks').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBTasks.body.data.items).toHaveLength(0);
    expect((await request(app).get(`/api/v1/tasks/${taskAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).put(`/api/v1/tasks/${taskAId}`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ version: 2, title: 'Hijack' })).status).toBe(404);
    expect((await request(app).delete(`/api/v1/tasks/${taskAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).get(`/api/v1/tasks/${taskAId}/attachments/${attAId}`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect(
      (
        await request(app)
          .post(`/api/v1/tasks/${taskAId}/attachments`)
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .attach('file', validPng, { filename: 'cross.png', contentType: 'image/png' })
      ).status
    ).toBe(404);
    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({ title: 'CrossWf', workflowId: wfAId })
      ).status
    ).toBe(404);

    // Cross-org projectId and assigneeId with a valid Org B workflowId must be rejected and create no task
    const wfBRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${orgB.adminToken}`)
      .send({
        name: `OrgB Valid Flow ${tag}`,
        stages: [{ name: 'Open', orderIndex: 1, isInitial: true }],
      });
    expect(wfBRes.status).toBe(201);
    const wfBId = wfBRes.body.data.workflow.id as string;

    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({
            title: `CrossProject ${tag}`,
            workflowId: wfBId,
            projectId: projectAId,
          })
      ).status
    ).toBe(404);

    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', `Bearer ${orgB.adminToken}`)
          .send({
            title: `CrossAssignee ${tag}`,
            workflowId: wfBId,
            assigneeId: empA.id,
          })
      ).status
    ).toBe(404);

    const orgBRejectedTasksCount = await prisma.task.count({
      where: {
        organizationId: orgB.orgId,
        title: { in: [`CrossProject ${tag}`, `CrossAssignee ${tag}`] },
      },
    });
    expect(orgBRejectedTasksCount).toBe(0);

    // 6. Issues IDOR
    const orgBIssues = await request(app).get('/api/v1/issues').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBIssues.body.data.items).toHaveLength(0);
    expect((await request(app).post(`/api/v1/tasks/${taskAId}/issues`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ title: 'Cross-org blocker', description: 'Must fail 404' })).status).toBe(404);
    expect((await request(app).put(`/api/v1/issues/${issueAId}/resolve`).set('Authorization', `Bearer ${orgB.adminToken}`).send({ resolutionDetails: 'Hijack' })).status).toBe(404);

    // 7. Approvals IDOR
    const orgBApprovals = await request(app).get('/api/v1/approvals').set('Authorization', `Bearer ${mgrB.token}`);
    expect(orgBApprovals.body.data.items).toHaveLength(0);
    expect((await request(app).put(`/api/v1/approvals/${approvalAId}/decision`).set('Authorization', `Bearer ${mgrB.token}`).send({ decision: ApprovalStatus.REJECTED })).status).toBe(404);

    // 8. Attendance IDOR
    const orgBAttTargetUser = await request(app)
      .get('/api/v1/attendance/history')
      .query({ userId: empA.id })
      .set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBAttTargetUser.status).toBe(404);

    const orgBAttList = await request(app)
      .get('/api/v1/attendance/history')
      .set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBAttList.status).toBe(200);
    expect(orgBAttList.body.data.items).toHaveLength(0);

    // 9. Notifications & Push token IDOR
    const orgBNotifs = await request(app).get('/api/v1/notifications').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBNotifs.body.data.items).toHaveLength(0);
    expect((await request(app).patch(`/api/v1/notifications/${notifAId}/read`).set('Authorization', `Bearer ${orgB.adminToken}`)).status).toBe(404);
    expect((await request(app).delete('/api/v1/notifications/push-token').set('Authorization', `Bearer ${orgB.adminToken}`).send({ token: pushTokenA })).status).toBe(200);
    const pushStillOwnedByA = await prisma.pushDeviceToken.findUnique({ where: { token: pushTokenA } });
    expect(pushStillOwnedByA?.userId).toBe(empA.id);

    // 10. Analytics isolation
    const orgBDash = await request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBDash.status).toBe(200);
    expect(orgBDash.body.data.totalTasks).toBe(0);
    expect(orgBDash.body.data.openIssuesCount).toBe(0);
    expect(orgBDash.body.data.pendingApprovalsCount).toBe(0);
    expect(orgBDash.body.data.totalProjectsCount).toBe(0);
    expect(orgBDash.body.data.totalDepartmentsCount).toBe(0);
    expect(orgBDash.body.data.activeCheckInsCount).toBe(0);

    const orgBReports = await request(app).get('/api/v1/analytics/reports').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBReports.status).toBe(200);
    expect(orgBReports.body.data.tasksByStatus).toHaveLength(0);
    expect(orgBReports.body.data.issuesByStatus).toHaveLength(0);
    expect(orgBReports.body.data.approvalsByStatus).toHaveLength(0);
    expect(orgBReports.body.data.projectsByStatus).toHaveLength(0);
    expect(orgBReports.body.data.attendanceSummary.completedSessions).toBe(0);

    // 11. Calendar isolation
    const orgBCal = await request(app).get('/api/v1/calendar/events').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBCal.status).toBe(200);
    expect(orgBCal.body.data.events).toHaveLength(0);

    // 12. Audit isolation (even with explicit entityId or actorId filter targeting OrgA)
    const orgBAudit = await request(app)
      .get('/api/v1/audit')
      .query({ entityId: taskAId })
      .set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBAudit.status).toBe(200);
    expect(orgBAudit.body.data.items).toHaveLength(0);

    // 13. Settings org isolation (GET and PUT remain isolated to caller's organization)
    const orgBSettingsGet = await request(app).get('/api/v1/settings/org').set('Authorization', `Bearer ${orgB.adminToken}`);
    expect(orgBSettingsGet.status).toBe(200);
    expect(orgBSettingsGet.body.data.organization.id).toBe(orgB.orgId);
    expect(orgBSettingsGet.body.data.organization.id).not.toBe(orgA.orgId);

    const orgBSettingsPut = await request(app)
      .put('/api/v1/settings/org')
      .set('Authorization', `Bearer ${orgB.adminToken}`)
      .send({ name: `Renamed OrgB Only ${tag}` });
    expect(orgBSettingsPut.status).toBe(200);
    expect(orgBSettingsPut.body.data.organization.id).toBe(orgB.orgId);

    const orgAAfterOrgBUpdate = await prisma.organization.findUnique({ where: { id: orgA.orgId } });
    expect(orgAAfterOrgBUpdate?.name).toBe(orgA.orgName);
  }, 30000);

  it('enforces the complete ADMIN / MANAGER / EMPLOYEE RBAC permission matrix across every module', async () => {
    const app = createApp();
    const tag = uniqueTag();
    const org = await registerOrgAndAdmin(app, 'Matrix');

    const deptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Engineering ${tag}`, code: 'ENG' });
    expect(deptRes.status).toBe(201);
    const deptId = deptRes.body.data.department.id as string;

    const mgr = await inviteAndAcceptUser(app, org.adminToken, `mx-mgr-${tag}@example.com`, UserRole.MANAGER, deptId);
    const emp1 = await inviteAndAcceptUser(app, org.adminToken, `mx-emp1-${tag}@example.com`, UserRole.EMPLOYEE, deptId);
    const emp2 = await inviteAndAcceptUser(app, org.adminToken, `mx-emp2-${tag}@example.com`, UserRole.EMPLOYEE, deptId);

    const projectRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ name: `Matrix Project ${tag}`, departmentId: deptId });
    expect(projectRes.status).toBe(201);
    const projectId = projectRes.body.data.project.id as string;

    const wfRes = await request(app)
      .post('/api/v1/workflows')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({
        name: `Matrix Flow ${tag}`,
        stages: [
          { name: 'Todo', orderIndex: 1, isInitial: true, requiresApproval: false },
          { name: 'Review', orderIndex: 2, requiresApproval: true },
          { name: 'Done', orderIndex: 3, isFinal: true, requiresApproval: false },
        ],
      });
    expect(wfRes.status).toBe(201);
    const wfId = wfRes.body.data.workflow.id as string;
    const stages = wfRes.body.data.workflow.stages as Array<{ id: string }>;

    const emp1TaskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `Emp1 Task ${tag}`, projectId, workflowId: wfId, assigneeId: emp1.id });
    expect(emp1TaskRes.status).toBe(201);
    const emp1TaskId = emp1TaskRes.body.data.task.id as string;

    // Move to review so an approval exists + report blocker issue
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${emp1TaskId}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 1, currentStageId: stages[1].id })
      ).status
    ).toBe(200);
    const approvals = await request(app).get('/api/v1/approvals').set('Authorization', `Bearer ${mgr.token}`);
    const approvalId = approvals.body.data.items[0].id as string;

    const issueRes = await request(app)
      .post(`/api/v1/tasks/${emp1TaskId}/issues`)
      .set('Authorization', `Bearer ${emp1.token}`)
      .send({ title: `Blocker ${tag}`, description: 'Needs fix' });
    expect(issueRes.status).toBe(201);
    const issueId = issueRes.body.data.issue.id as string;

    // --- Users RBAC: ADMIN all, MANAGER read-only, EMPLOYEE none ---
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${org.adminToken}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/users/${emp1.id}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);
    expect((await request(app).get('/api/v1/users').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).get(`/api/v1/users/${emp1.id}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).post('/api/v1/users/invite').set('Authorization', `Bearer ${mgr.token}`).send({ email: `m-inv-${tag}@example.com`, role: UserRole.EMPLOYEE })).status).toBe(403);
    expect((await request(app).put(`/api/v1/users/${emp1.id}`).set('Authorization', `Bearer ${mgr.token}`).send({ role: UserRole.MANAGER })).status).toBe(403);
    expect((await request(app).patch(`/api/v1/users/${emp1.id}/status`).set('Authorization', `Bearer ${mgr.token}`).send({ isActive: false })).status).toBe(403);

    // --- Departments RBAC: ALL read, ADMIN-only write ---
    expect((await request(app).get('/api/v1/departments').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/departments/${deptId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).post('/api/v1/departments').set('Authorization', `Bearer ${mgr.token}`).send({ name: 'MgrDept' })).status).toBe(403);
    expect((await request(app).put(`/api/v1/departments/${deptId}`).set('Authorization', `Bearer ${mgr.token}`).send({ name: 'MgrEdit' })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/departments/${deptId}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(403);
    expect((await request(app).post('/api/v1/departments').set('Authorization', `Bearer ${emp1.token}`).send({ name: 'EmpDept' })).status).toBe(403);

    // --- Projects RBAC: ALL read, ADMIN/MANAGER write ---
    expect((await request(app).get('/api/v1/projects').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).post('/api/v1/projects').set('Authorization', `Bearer ${emp1.token}`).send({ name: 'EmpProj' })).status).toBe(403);
    expect((await request(app).put(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${emp1.token}`).send({ name: 'EmpProj' })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).put(`/api/v1/projects/${projectId}`).set('Authorization', `Bearer ${mgr.token}`).send({ description: 'Mgr updated' })).status).toBe(200);

    // --- Workflows RBAC: ALL read, ADMIN/MANAGER write/reorder, ADMIN-only delete ---
    expect((await request(app).get('/api/v1/workflows').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).get(`/api/v1/workflows/${wfId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(200);
    expect((await request(app).post('/api/v1/workflows').set('Authorization', `Bearer ${emp1.token}`).send({ name: 'EmpWf', stages: [{ name: 'A', orderIndex: 1, isInitial: true }] })).status).toBe(403);
    expect((await request(app).put(`/api/v1/workflows/${wfId}`).set('Authorization', `Bearer ${emp1.token}`).send({ name: 'EmpWf' })).status).toBe(403);
    expect((await request(app).put(`/api/v1/workflows/${wfId}/stages/reorder`).set('Authorization', `Bearer ${emp1.token}`).send({ stageIds: stages.map((s) => s.id) })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/workflows/${wfId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/workflows/${wfId}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(403);

    // --- Tasks RBAC: EMPLOYEE task ownership + field restrictions + no assign to others ---
    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ title: 'AssignToOther', workflowId: wfId, assigneeId: emp2.id })
      ).status
    ).toBe(403);
    expect((await request(app).get(`/api/v1/tasks/${emp1TaskId}`).set('Authorization', `Bearer ${emp2.token}`)).status).toBe(403);
    expect((await request(app).put(`/api/v1/tasks/${emp1TaskId}`).set('Authorization', `Bearer ${emp2.token}`).send({ version: 2, title: 'Steal' })).status).toBe(403);
    expect((await request(app).post(`/api/v1/tasks/${emp1TaskId}/issues`).set('Authorization', `Bearer ${emp2.token}`).send({ title: 'Unauthorized', description: 'No access' })).status).toBe(403);
    expect((await request(app).delete(`/api/v1/tasks/${emp1TaskId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect(
      (
        await request(app)
          .put(`/api/v1/tasks/${emp1TaskId}`)
          .set('Authorization', `Bearer ${emp1.token}`)
          .send({ version: 2, assigneeId: emp2.id })
      ).status
    ).toBe(403);

    // --- Issues & Approvals RBAC ---
    expect((await request(app).get('/api/v1/issues').set('Authorization', `Bearer ${emp2.token}`)).body.data.items).toHaveLength(0);
    expect((await request(app).put(`/api/v1/issues/${issueId}/resolve`).set('Authorization', `Bearer ${emp1.token}`).send({ resolutionDetails: 'Self resolve' })).status).toBe(403);
    expect((await request(app).get('/api/v1/approvals').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).put(`/api/v1/approvals/${approvalId}/decision`).set('Authorization', `Bearer ${emp1.token}`).send({ decision: ApprovalStatus.APPROVED })).status).toBe(403);
    expect((await request(app).put(`/api/v1/issues/${issueId}/resolve`).set('Authorization', `Bearer ${org.adminToken}`).send({ resolutionDetails: 'Admin unblocked' })).status).toBe(200);
    expect((await request(app).put(`/api/v1/approvals/${approvalId}/decision`).set('Authorization', `Bearer ${mgr.token}`).send({ decision: ApprovalStatus.APPROVED })).status).toBe(200);

    // --- Attendance, Analytics, Audit, Settings RBAC ---
    expect((await request(app).get('/api/v1/attendance/history').query({ userId: emp1.id }).set('Authorization', `Bearer ${emp2.token}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/attendance/history').query({ userId: emp1.id }).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);

    const emp2Dash = await request(app).get('/api/v1/analytics/dashboard').set('Authorization', `Bearer ${emp2.token}`);
    expect(emp2Dash.status).toBe(200);
    expect(emp2Dash.body.data.totalTasks).toBe(0);
    expect(emp2Dash.body.data.activeUsersCount).toBeUndefined();
    expect((await request(app).get('/api/v1/analytics/reports').set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).get('/api/v1/analytics/reports').set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);

    // Audit log scoping: EMPLOYEE cannot see USER_INVITED admin audit logs or emp1's task logs
    const emp2Audit = await request(app).get('/api/v1/audit').set('Authorization', `Bearer ${emp2.token}`);
    expect(emp2Audit.status).toBe(200);
    expect(emp2Audit.body.data.items).toHaveLength(0);

    const adminAudit = await request(app).get('/api/v1/audit').set('Authorization', `Bearer ${org.adminToken}`);
    expect(adminAudit.status).toBe(200);
    expect(adminAudit.body.data.items.some((e: { action: string }) => e.action === 'USER_INVITED')).toBe(true);

    // Settings org write: ADMIN only (MANAGER & EMPLOYEE get 403)
    expect((await request(app).put('/api/v1/settings/org').set('Authorization', `Bearer ${mgr.token}`).send({ name: 'Mgr Rename' })).status).toBe(403);
    expect((await request(app).put('/api/v1/settings/org').set('Authorization', `Bearer ${emp1.token}`).send({ name: 'Emp Rename' })).status).toBe(403);
    expect((await request(app).put('/api/v1/settings/org').set('Authorization', `Bearer ${org.adminToken}`).send({ name: `Verified Matrix Org ${tag}` })).status).toBe(200);

    // --- Allowed DELETE RBAC positive paths (Tasks, Projects, Departments) ---
    const delTaskByMgrRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ title: `Disposable Task Mgr ${tag}`, workflowId: wfId });
    expect(delTaskByMgrRes.status).toBe(201);
    const disposableTaskMgrId = delTaskByMgrRes.body.data.task.id as string;
    expect((await request(app).delete(`/api/v1/tasks/${disposableTaskMgrId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/tasks/${disposableTaskMgrId}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);

    const delTaskByAdminRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ title: `Disposable Task Admin ${tag}`, workflowId: wfId });
    expect(delTaskByAdminRes.status).toBe(201);
    const disposableTaskAdminId = delTaskByAdminRes.body.data.task.id as string;
    expect((await request(app).delete(`/api/v1/tasks/${disposableTaskAdminId}`).set('Authorization', `Bearer ${org.adminToken}`)).status).toBe(200);

    const delProjMgrRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${mgr.token}`)
      .send({ name: `Disposable Proj Mgr ${tag}` });
    expect(delProjMgrRes.status).toBe(201);
    const disposableProjMgrId = delProjMgrRes.body.data.project.id as string;
    expect((await request(app).delete(`/api/v1/projects/${disposableProjMgrId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/projects/${disposableProjMgrId}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(200);

    const delProjAdminRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Disposable Proj Admin ${tag}` });
    expect(delProjAdminRes.status).toBe(201);
    const disposableProjAdminId = delProjAdminRes.body.data.project.id as string;
    expect((await request(app).delete(`/api/v1/projects/${disposableProjAdminId}`).set('Authorization', `Bearer ${org.adminToken}`)).status).toBe(200);

    const delDeptRes = await request(app)
      .post('/api/v1/departments')
      .set('Authorization', `Bearer ${org.adminToken}`)
      .send({ name: `Disposable Dept ${tag}`, code: 'DEL' });
    expect(delDeptRes.status).toBe(201);
    const disposableDeptId = delDeptRes.body.data.department.id as string;
    expect((await request(app).delete(`/api/v1/departments/${disposableDeptId}`).set('Authorization', `Bearer ${emp1.token}`)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/departments/${disposableDeptId}`).set('Authorization', `Bearer ${mgr.token}`)).status).toBe(403);
    expect((await request(app).delete(`/api/v1/departments/${disposableDeptId}`).set('Authorization', `Bearer ${org.adminToken}`)).status).toBe(200);
  }, 30000);
});
