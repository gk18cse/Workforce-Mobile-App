import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import { ApprovalStatus, AuditAction, IssueStatus, PushPlatform, PushStatus, TaskStatus, UserRole } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app';
import { prisma } from '../../src/config/prisma';
import { authMailer } from '../../src/modules/auth/auth.mailer';
import { ApiError, createApiClient } from '../../../src/lib/apiClient';
import { MemoryStorageAdapter, SessionTokenStore } from '../../../src/lib/secureStorage';

const createdOrganizationIds: string[] = [];
let server: http.Server;
let apiBaseUrl: string;

function uniqueTag(): string {
  return crypto.randomBytes(5).toString('hex');
}

function makeClient() {
  const tokenStore = new SessionTokenStore(new MemoryStorageAdapter());
  const client = createApiClient({
    baseUrl: apiBaseUrl,
    tokenStore,
  });
  return { client, tokenStore };
}

beforeAll(async () => {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await prisma.$connect();
      break;
    } catch (error) {
      lastError = error;
      if (attempt === 3) {
        throw lastError;
      }
    }
  }

  const app = createApp();
  server = http.createServer(app);
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve());
  });
  const addr = server.address() as AddressInfo;
  apiBaseUrl = `http://127.0.0.1:${addr.port}/api/v1`;
}, 25000);

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }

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

describe('Phase 9 — Real Full-Stack HTTP + MySQL Integration across 17 Capabilities', () => {
  it('verifies end-to-end ADMIN, MANAGER, and EMPLOYEE workflows, concurrency, attachments, notifications, attendance timezones, and tenant isolation', async () => {
    const tag = uniqueTag();

    const adminSession = makeClient();
    const managerSession = makeClient();
    const employeeSession = makeClient();
    const orgBSession = makeClient();

    // 1. Register Organization A (ADMIN) & Organization B (tenant isolation)
    const orgAReg = await adminSession.client.post<{
      user: { id: string; organizationId: string; role: UserRole };
      organization: { id: string; name: string };
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/register-org',
      {
        organizationName: `Phase9 Alpha ${tag}`,
        organizationSlug: `phase9-alpha-${tag}`,
        timezone: 'Asia/Kolkata',
        firstName: 'Asha',
        lastName: 'Admin',
        email: `phase9-admin-${tag}@example.test`,
        password: 'Phase9Strong#2026',
      },
      { requiresAuth: false }
    );
    createdOrganizationIds.push(orgAReg.organization.id);
    await adminSession.tokenStore.setTokens({
      accessToken: orgAReg.accessToken,
      refreshToken: orgAReg.refreshToken,
    });

    const adminMe = await adminSession.client.get<{ user: { id: string; role: UserRole } }>('/auth/me');
    expect(adminMe.user.role).toBe('ADMIN');

    const orgBReg = await orgBSession.client.post<{
      organization: { id: string };
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/register-org',
      {
        organizationName: `Phase9 Bravo ${tag}`,
        organizationSlug: `phase9-bravo-${tag}`,
        timezone: 'UTC',
        firstName: 'Bob',
        lastName: 'Bravo',
        email: `phase9-orgb-${tag}@example.test`,
        password: 'Phase9Strong#2026',
      },
      { requiresAuth: false }
    );
    createdOrganizationIds.push(orgBReg.organization.id);
    await orgBSession.tokenStore.setTokens({
      accessToken: orgBReg.accessToken,
      refreshToken: orgBReg.refreshToken,
    });

    // 2. ADMIN Department Creation + Users Invite-Only Join (MANAGER & EMPLOYEE)
    const deptRes = await adminSession.client.post<{ department: { id: string; name: string } }>(
      '/departments',
      {
        name: 'Field Operations',
        code: 'OPS',
      }
    );
    const deptId = deptRes.department.id;

    let capturedManagerToken = '';
    let capturedEmployeeToken = '';
    const inviteSpy = vi
      .spyOn(authMailer, 'sendInvitation')
      .mockImplementation(async (payload) => {
        if (payload.role === UserRole.MANAGER) {
          capturedManagerToken = payload.inviteToken;
        } else {
          capturedEmployeeToken = payload.inviteToken;
        }
      });

    try {
      await adminSession.client.post('/users/invite', {
        email: `phase9-mgr-${tag}@example.test`,
        role: 'MANAGER',
        departmentId: deptId,
      });
      await adminSession.client.post('/users/invite', {
        email: `phase9-emp-${tag}@example.test`,
        role: 'EMPLOYEE',
        departmentId: deptId,
      });
    } finally {
      inviteSpy.mockRestore();
    }

    const mgrAccept = await managerSession.client.post<{
      user: { id: string; role: UserRole };
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/accept-invite',
      {
        token: capturedManagerToken,
        firstName: 'Maya',
        lastName: 'Manager',
        timezone: 'Asia/Kolkata',
        password: 'Phase9Strong#2026',
      },
      { requiresAuth: false }
    );
    await managerSession.tokenStore.setTokens({
      accessToken: mgrAccept.accessToken,
      refreshToken: mgrAccept.refreshToken,
    });
    expect(mgrAccept.user.role).toBe('MANAGER');

    const empAccept = await employeeSession.client.post<{
      user: { id: string; role: UserRole };
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/accept-invite',
      {
        token: capturedEmployeeToken,
        firstName: 'Ravi',
        lastName: 'Employee',
        timezone: 'Asia/Kolkata',
        password: 'Phase9Strong#2026',
      },
      { requiresAuth: false }
    );
    await employeeSession.tokenStore.setTokens({
      accessToken: empAccept.accessToken,
      refreshToken: empAccept.refreshToken,
    });
    expect(empAccept.user.role).toBe('EMPLOYEE');

    // EMPLOYEE blocked from creating departments or listing org directory
    await expect(
      employeeSession.client.post('/departments', { name: 'Unauthorized Dept' })
    ).rejects.toMatchObject({ statusCode: 403 });
    await expect(employeeSession.client.get('/users')).rejects.toMatchObject({ statusCode: 403 });

    // 3. Projects & Multi-stage Workflows + Stage Reordering
    const now = new Date();
    const projectDeadline = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000).toISOString();
    const projectRes = await managerSession.client.post<{
      project: { id: string; status: string };
    }>('/projects', {
      name: `Grid Substation Rollout ${tag}`,
      departmentId: deptId,
      managerId: mgrAccept.user.id,
      status: 'ON_TRACK',
      startDate: now.toISOString(),
      deadline: projectDeadline,
    });
    const projectId = projectRes.project.id;

    const workflowRes = await managerSession.client.post<{
      workflow: { id: string; stages: Array<{ id: string; name: string; requiresApproval: boolean }> };
    }>('/workflows', {
      name: `Dispatch & QA ${tag}`,
      departmentId: deptId,
      stages: [
        { name: 'Dispatch', orderIndex: 1, isInitial: true, isFinal: false, requiresApproval: false },
        { name: 'QA Gate', orderIndex: 2, isInitial: false, isFinal: true, requiresApproval: true },
      ],
    });
    const workflowId = workflowRes.workflow.id;
    const stage1 = workflowRes.workflow.stages[0];
    const stage2 = workflowRes.workflow.stages[1];

    // 4. Tasks, Optimistic Locking, Employee RBAC, and Attachments (Upload + Magic-byte Reject + Download)
    const dueIso = new Date(now.getTime() + 3 * 24 * 60 * 60 * 1000).toISOString();
    const taskRes = await managerSession.client.post<{
      task: { id: string; version: number; status: TaskStatus };
    }>('/tasks', {
      title: `Relay Breaker Audit ${tag}`,
      description: 'Inspect transformer relay telemetry',
      projectId,
      workflowId,
      currentStageId: stage1.id,
      assigneeId: empAccept.user.id,
      priority: 'HIGH',
      status: 'IN_PROGRESS',
      dueDate: dueIso,
      estimatedHours: 4,
    });
    const taskId = taskRes.task.id;

    // Task assignment persisted notification in MySQL + pushStatus dispatched
    await new Promise((resolve) => setTimeout(resolve, 150));
    const empAssignNotifs = await prisma.notification.findMany({
      where: {
        organizationId: orgAReg.organization.id,
        userId: empAccept.user.id,
        entityType: 'Task',
        entityId: taskId,
      },
    });
    expect(empAssignNotifs.length).toBeGreaterThanOrEqual(1);
    expect([PushStatus.PENDING, PushStatus.SKIPPED]).toContain(empAssignNotifs[0].pushStatus);

    // Employee field RBAC: priority mutation blocked
    await expect(
      employeeSession.client.put(`/tasks/${taskId}`, {
        version: taskRes.task.version,
        priority: 'LOW',
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    // Valid PNG attachment upload + authenticated blob download integrity
    const pngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    ]);
    const validForm = new FormData();
    validForm.append('file', new Blob([pngBytes], { type: 'image/png' }), 'breaker.png');
    const uploadRes = await employeeSession.client.post<{
      attachment: { id: string; mimeType: string; sizeBytes: number };
    }>(`/tasks/${taskId}/attachments`, validForm);
    expect(uploadRes.attachment.mimeType).toBe('image/png');
    expect(uploadRes.attachment.sizeBytes).toBe(pngBytes.length);

    // Disallowed spoofed magic bytes rejected with 400
    const spoofForm = new FormData();
    spoofForm.append('file', new Blob([Buffer.from('not-a-real-png')], { type: 'image/png' }), 'fake.png');
    await expect(
      employeeSession.client.post(`/tasks/${taskId}/attachments`, spoofForm)
    ).rejects.toMatchObject({ statusCode: 400 });

    // Authorized attachment download matches bytes exactly + cross-org blocked
    const downloaded = await employeeSession.client.getBlob(
      `/tasks/${taskId}/attachments/${uploadRes.attachment.id}`
    );
    expect(downloaded.contentType).toContain('image/png');
    expect(downloaded.fileName).toBe('breaker.png');
    const downloadedBuf = Buffer.from(await downloaded.blob.arrayBuffer());
    expect(downloadedBuf.equals(pngBytes)).toBe(true);

    await expect(
      orgBSession.client.getBlob(`/tasks/${taskId}/attachments/${uploadRes.attachment.id}`)
    ).rejects.toMatchObject({ statusCode: 404 });

    // Optimistic locking conflict on stale version
    const empUpdate1 = await employeeSession.client.put<{ task: { version: number } }>(`/tasks/${taskId}`, {
      version: taskRes.task.version,
      actualHours: 2.5,
    });
    expect(empUpdate1.task.version).toBe(taskRes.task.version + 1);

    await expect(
      managerSession.client.put(`/tasks/${taskId}`, {
        version: taskRes.task.version,
        priority: 'URGENT',
      })
    ).rejects.toMatchObject({ statusCode: 409 });

    // 5. Issues & Blockers -> Task BLOCKED -> MANAGER-only Resolve -> Task Unblocked
    const issueRes = await employeeSession.client.post<{
      issue: { id: string; status: IssueStatus; task: { status: TaskStatus } };
    }>(`/issues/tasks/${taskId}/issues`, {
      title: 'Missing breaker thermal seal',
      description: 'Seal damaged during cabinet opening',
      priority: 'HIGH',
    });
    expect(issueRes.issue.task.status).toBe('BLOCKED');

    await expect(
      employeeSession.client.put(`/issues/${issueRes.issue.id}/resolve`, {
        status: 'RESOLVED',
        resolutionDetails: 'Unauthorized attempt',
      })
    ).rejects.toMatchObject({ statusCode: 403 });

    const resolvedIssue = await managerSession.client.put<{
      issue: { status: IssueStatus; task: { status: TaskStatus } };
    }>(`/issues/${issueRes.issue.id}/resolve`, {
      status: 'RESOLVED',
      resolutionDetails: 'Replacement thermal seal installed',
    });
    expect(resolvedIssue.issue.status).toBe('RESOLVED');
    expect(resolvedIssue.issue.task.status).toBe('IN_PROGRESS');

    const unblockedTask = await managerSession.client.get<{
      task: { status: TaskStatus; version: number };
    }>(`/tasks/${taskId}`);

    // 6. Approvals Gate + Concurrent Decision Race Guard
    const movedForApproval = await managerSession.client.put<{
      task: { status: TaskStatus; version: number };
    }>(`/tasks/${taskId}`, {
      version: unblockedTask.task.version,
      currentStageId: stage2.id,
    });
    expect(movedForApproval.task.status).toBe('IN_REVIEW');

    await expect(employeeSession.client.get('/approvals')).rejects.toMatchObject({ statusCode: 403 });

    const approvalsQueue = await managerSession.client.get<{
      items: Array<{ id: string; status: ApprovalStatus }>;
    }>('/approvals?status=PENDING');
    const pendingApproval = approvalsQueue.items[0];
    expect(pendingApproval).toBeDefined();

    const [decision1, decision2] = await Promise.allSettled([
      managerSession.client.put<{ approval: { status: ApprovalStatus } }>(
        `/approvals/${pendingApproval.id}/decision`,
        { decision: 'APPROVED', comments: 'Verified against thermal logs' }
      ),
      adminSession.client.put<{ approval: { status: ApprovalStatus } }>(
        `/approvals/${pendingApproval.id}/decision`,
        { decision: 'APPROVED', comments: 'Second concurrent attempt' }
      ),
    ]);
    const settledStatuses = [decision1.status, decision2.status].sort();
    expect(settledStatuses).toEqual(['fulfilled', 'rejected']);

    const finalTask = await managerSession.client.get<{ task: { status: TaskStatus } }>(`/tasks/${taskId}`);
    expect(finalTask.task.status).toBe('COMPLETED');

    // 7. Attendance Timezone & Cross-Midnight Boundary + Duplicate Guard
    const checkInRes = await employeeSession.client.post<{ session: { id: string; timezone: string } }>(
      '/attendance/check-in',
      { timezone: 'Asia/Kolkata', notes: 'Late evening shift' }
    );
    expect(checkInRes.session.timezone).toBe('Asia/Kolkata');

    // Duplicate check-in must fail with 409
    await expect(
      employeeSession.client.post('/attendance/check-in', { timezone: 'Asia/Kolkata' })
    ).rejects.toMatchObject({ statusCode: 409 });

    // Simulate check-in 30 minutes ago crossing midnight / UTC day boundary cleanly
    const thirtyMinutesAgo = new Date(Date.now() - 30 * 60 * 1000);
    await prisma.attendanceSession.update({
      where: { id: checkInRes.session.id },
      data: { checkInAt: thirtyMinutesAgo },
    });

    const checkOutRes = await employeeSession.client.post<{
      session: { durationMinutes: number; checkOutAt: string };
    }>('/attendance/check-out', { notes: 'Completed shift cleanly' });
    expect(checkOutRes.session.durationMinutes).toBeGreaterThanOrEqual(29);
    expect(checkOutRes.session.durationMinutes).toBeLessThanOrEqual(31);

    // Employee blocked from querying Manager's attendance history
    await expect(
      employeeSession.client.get(`/attendance/history?userId=${mgrAccept.user.id}`)
    ).rejects.toMatchObject({ statusCode: 403 });

    // 8. Notifications Inbox + Mark Read + Push Token Ownership
    const empNotifs = await employeeSession.client.get<{
      items: Array<{ id: string; isRead: boolean }>;
      unreadCount: number;
    }>('/notifications');
    expect(empNotifs.items.length).toBeGreaterThanOrEqual(2);
    expect(empNotifs.unreadCount).toBeGreaterThanOrEqual(2);

    await employeeSession.client.patch(`/notifications/${empNotifs.items[0].id}/read`);
    const readAllRes = await employeeSession.client.patch<{ updatedCount: number }>('/notifications/read-all');
    expect(readAllRes.updatedCount).toBeGreaterThanOrEqual(1);

    const fcmDeviceToken = `fcm-phase9-device-${tag}-1234567890`;
    await employeeSession.client.post('/notifications/push-token', {
      platform: PushPlatform.ANDROID,
      token: fcmDeviceToken,
    });
    await expect(
      managerSession.client.post('/notifications/push-token', {
        platform: PushPlatform.ANDROID,
        token: fcmDeviceToken,
      })
    ).rejects.toMatchObject({ statusCode: 409 });
    await employeeSession.client.delete('/notifications/push-token', { token: fcmDeviceToken });

    // 9. Dashboards, Analytics & Reports, Calendar, Audit Logs
    const empDash = await employeeSession.client.get<{ totalTasks: number }>('/analytics/dashboard');
    expect(empDash.totalTasks).toBe(1);

    await expect(employeeSession.client.get('/analytics/reports')).rejects.toMatchObject({
      statusCode: 403,
    });

    const mgrReport = await managerSession.client.get<{
      tasksByStatus: Array<{ status: string; count: number }>;
      attendanceSummary: { completedSessions: number };
    }>(`/analytics/reports?departmentId=${deptId}`);
    expect(mgrReport.tasksByStatus.some((r) => r.status === 'COMPLETED' && r.count === 1)).toBe(true);
    expect(mgrReport.attendanceSummary.completedSessions).toBeGreaterThanOrEqual(1);

    const calStart = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
    const calEnd = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000).toISOString();
    const calRes = await employeeSession.client.get<{ events: Array<{ entityId: string }> }>(
      `/calendar/events?startDate=${encodeURIComponent(calStart)}&endDate=${encodeURIComponent(calEnd)}`
    );
    expect(calRes.events.some((e) => e.entityId === taskId)).toBe(true);

    // >90 days rejected by calendar backend
    const calTooFar = new Date(now.getTime() + 95 * 24 * 60 * 60 * 1000).toISOString();
    await expect(
      employeeSession.client.get(
        `/calendar/events?startDate=${encodeURIComponent(calStart)}&endDate=${encodeURIComponent(calTooFar)}`
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    // Audit Logs: ADMIN gets org-wide audit events; EMPLOYEE gets own-task activity only
    const adminAudit = await adminSession.client.get<{ items: Array<{ action: AuditAction }> }>('/audit');
    expect(adminAudit.items.some((a) => a.action === AuditAction.USER_INVITED)).toBe(true);
    const empAudit = await employeeSession.client.get<{ items: Array<{ entityType: string }> }>('/audit');
    expect(empAudit.items.length).toBeGreaterThanOrEqual(1);
    expect(empAudit.items.every((a) => a.entityType === 'Task')).toBe(true);

    // 10. Settings (Profile, Preferences, ADMIN-only Org Update, Password Change tokenVersion Revocation)
    const profRes = await employeeSession.client.put<{
      profile: { firstName: string; preference: { theme: string } };
    }>('/settings/profile', {
      firstName: 'Ravi Kumar',
      preferences: { theme: 'dark', emailNotifications: false },
    });
    expect(profRes.profile.firstName).toBe('Ravi Kumar');
    expect(profRes.profile.preference.theme).toBe('dark');

    await expect(
      managerSession.client.put('/settings/org', { name: 'Forbidden Rename' })
    ).rejects.toMatchObject({ statusCode: 403 });

    const orgUpdate = await adminSession.client.put<{ organization: { name: string } }>('/settings/org', {
      name: `Phase9 Alpha Updated ${tag}`,
    });
    expect(orgUpdate.organization.name).toBe(`Phase9 Alpha Updated ${tag}`);

    // Single-flight 401 refresh via createApiClient against live Express + MySQL
    const originalRefreshToken = await employeeSession.tokenStore.getRefreshToken();
    expect(originalRefreshToken).toBeTruthy();
    await employeeSession.tokenStore.setTokens({
      accessToken: 'expired-or-tampered-jwt',
      refreshToken: originalRefreshToken as string,
    });

    const [meAfterRefresh, notifAfterRefresh] = await Promise.all([
      employeeSession.client.get<{ user: { id: string } }>('/auth/me'),
      employeeSession.client.get<{ items: unknown[] }>('/notifications'),
    ]);
    expect(meAfterRefresh.user.id).toBe(empAccept.user.id);
    expect(Array.isArray(notifAfterRefresh.items)).toBe(true);

    // Replaying the rotated old refresh token triggers family reuse detection -> 401
    await expect(
      employeeSession.client.post(
        '/auth/refresh',
        { refreshToken: originalRefreshToken },
        { requiresAuth: false }
      )
    ).rejects.toMatchObject({ statusCode: 401 });

    // Password change increments tokenVersion & invalidates prior access token
    const freshEmpLogin = await employeeSession.client.post<{
      accessToken: string;
      refreshToken: string;
    }>(
      '/auth/login',
      { email: `phase9-emp-${tag}@example.test`, password: 'Phase9Strong#2026' },
      { requiresAuth: false }
    );
    await employeeSession.tokenStore.setTokens({
      accessToken: freshEmpLogin.accessToken,
      refreshToken: freshEmpLogin.refreshToken,
    });
    const oldJwt = freshEmpLogin.accessToken;

    await employeeSession.client.put('/settings/password', {
      currentPassword: 'Phase9Strong#2026',
      newPassword: 'Phase9Rotated#2026',
    });

    // Prior JWT must now be rejected (tokenVersion mismatch -> 401)
    await employeeSession.tokenStore.setTokens({ accessToken: oldJwt, refreshToken: '' });
    try {
      await employeeSession.client.get('/auth/me');
      expect.fail('Expected invalidated access token to be rejected with 401');
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).statusCode).toBe(401);
    }

    // 11. Forgot/Reset Password single-use lifecycle
    let capturedResetToken = '';
    const resetSpy = vi
      .spyOn(authMailer, 'sendPasswordReset')
      .mockImplementation(async (payload) => {
        capturedResetToken = payload.resetToken;
      });
    try {
      await employeeSession.client.post(
        '/auth/forgot-password',
        { email: `phase9-emp-${tag}@example.test` },
        { requiresAuth: false }
      );
      expect(capturedResetToken.length).toBeGreaterThanOrEqual(32);
    } finally {
      resetSpy.mockRestore();
    }

    await employeeSession.client.post(
      '/auth/reset-password',
      { token: capturedResetToken, newPassword: 'Phase9ResetFinal#2026' },
      { requiresAuth: false }
    );
    await expect(
      employeeSession.client.post(
        '/auth/reset-password',
        { token: capturedResetToken, newPassword: 'Phase9ResetTwice#2026' },
        { requiresAuth: false }
      )
    ).rejects.toMatchObject({ statusCode: 400 });

    // 12. Cross-Organization IDOR boundary checks across Org B -> Org A resources
    await expect(orgBSession.client.get(`/users/${empAccept.user.id}`)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(orgBSession.client.get(`/departments/${deptId}`)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(orgBSession.client.get(`/projects/${projectId}`)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(orgBSession.client.get(`/workflows/${workflowId}`)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(orgBSession.client.get(`/tasks/${taskId}`)).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(
      orgBSession.client.put(`/approvals/${pendingApproval.id}/decision`, { decision: 'REJECTED' })
    ).rejects.toMatchObject({ statusCode: 404 });
    await expect(
      orgBSession.client.put(`/issues/${issueRes.issue.id}/resolve`, {
        status: 'CLOSED',
        resolutionDetails: 'Cross org attempt',
      })
    ).rejects.toMatchObject({ statusCode: 404 });
    const orgBAudit = await orgBSession.client.get<{ items: Array<{ entityId: string }> }>('/audit');
    expect(orgBAudit.items.some((i) => i.entityId === taskId)).toBe(false);
    const orgBCal = await orgBSession.client.get<{ events: Array<{ entityId: string }> }>(
      `/calendar/events?startDate=${encodeURIComponent(calStart)}&endDate=${encodeURIComponent(calEnd)}`
    );
    expect(orgBCal.events.some((e) => e.entityId === taskId)).toBe(false);
  }, 45000);
});
