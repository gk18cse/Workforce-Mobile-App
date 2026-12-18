import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import { createApiClient } from '../lib/apiClient';
import { createAppQueryClient } from '../lib/queryClient';
import { MemoryStorageAdapter, SessionTokenStore, sessionTokenStore } from '../lib/secureStorage';
import type { AuthUser } from '../types/auth';
import type {
  IssueItem,
  OrganizationUserSummary,
  ProjectSummary,
  TaskAttachmentItem,
  TaskDetail,
  WorkflowSummary,
} from '../types/workforce';
import { validateAttachmentFile } from './tasks/tasksSchemas';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeAuthUser(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: '11111111-1111-1111-1111-111111111111',
    organizationId: '22222222-2222-2222-2222-222222222222',
    departmentId: '33333333-3333-3333-3333-333333333333',
    email: 'linus@northstar.test',
    firstName: 'Linus',
    lastName: 'Torvalds',
    avatarUrl: null,
    role: 'MANAGER',
    timezone: 'UTC',
    isActive: true,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:00.000Z',
    organization: {
      id: '22222222-2222-2222-2222-222222222222',
      name: 'Northstar Field Ops',
      slug: 'northstar-ops',
      timezone: 'UTC',
      logoUrl: null,
    },
    department: {
      id: '33333333-3333-3333-3333-333333333333',
      name: 'Field Engineering',
      code: 'ENG',
    },
    ...overrides,
  };
}

interface Batch2World {
  user: AuthUser;
  users: OrganizationUserSummary[];
  projects: ProjectSummary[];
  workflows: WorkflowSummary[];
  tasks: TaskDetail[];
  issues: IssueItem[];
  simulateVersionConflictOnce?: boolean;
  failAttachmentUploadOnce?: boolean;
  failIssuesList?: boolean;
}

function createBatch2MockBackend(world: Batch2World) {
  const calls: Array<{ method: string; url: string; body?: unknown; isFormData?: boolean }> = [];

  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const isFormData = typeof FormData !== 'undefined' && init?.body instanceof FormData;
    const body =
      init?.body && !isFormData
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : undefined;
    calls.push({ method, url, body, isFormData });

    if (url.endsWith('/auth/me')) {
      return jsonResponse(200, { status: 'success', data: { user: world.user } });
    }
    if (url.includes('/notifications')) {
      return jsonResponse(200, {
        status: 'success',
        data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 8, total: 0, totalPages: 1 } },
      });
    }
    if (url.includes('/users') && method === 'GET') {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: world.users,
          pagination: { page: 1, limit: 100, total: world.users.length, totalPages: 1 },
        },
      });
    }
    if (url.includes('/projects') && method === 'GET') {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: world.projects,
          pagination: { page: 1, limit: 100, total: world.projects.length, totalPages: 1 },
        },
      });
    }
    if (url.includes('/workflows') && method === 'GET') {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: world.workflows,
          pagination: { page: 1, limit: 100, total: world.workflows.length, totalPages: 1 },
        },
      });
    }

    // ATTACHMENT DOWNLOAD
    if (url.match(/\/tasks\/[^/]+\/attachments\/[^/?]+$/) && method === 'GET') {
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (!auth || !auth.startsWith('Bearer ')) {
        return jsonResponse(401, { status: 'error', statusCode: 401, message: 'Unauthorized' });
      }
      return new Response('inspection-log-ok', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain',
          'Content-Disposition': "attachment; filename*=UTF-8''relay-report.txt",
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    // ATTACHMENT UPLOAD
    if (url.match(/\/tasks\/[^/]+\/attachments$/) && method === 'POST') {
      if (world.failAttachmentUploadOnce) {
        world.failAttachmentUploadOnce = false;
        return jsonResponse(500, {
          status: 'error',
          statusCode: 500,
          message: 'Storage subsystem temporarily unavailable',
        });
      }
      const taskId = url.split('/').slice(-2)[0];
      const formBody = init?.body instanceof FormData ? init.body : undefined;
      const file = formBody?.get('file') as File | undefined;
      const att: TaskAttachmentItem = {
        id: `att-${Date.now()}`,
        originalName: file?.name ?? 'upload.txt',
        mimeType: file?.type || 'text/plain',
        sizeBytes: file?.size ?? 128,
        uploadedById: world.user.id,
        createdAt: '2026-12-18T10:00:00.000Z',
      };
      world.tasks = world.tasks.map((t) =>
        t.id === taskId
          ? {
              ...t,
              attachments: [att, ...t.attachments],
              _count: { ...t._count, attachments: t._count.attachments + 1 },
            }
          : t
      );
      return jsonResponse(201, { status: 'success', data: { attachment: att } });
    }

    // ISSUES ON TASK
    if (url.match(/\/issues\/tasks\/[^/]+\/issues$/) && method === 'POST') {
      const taskId = url.split('/').slice(-2)[0];
      const task = world.tasks.find((t) => t.id === taskId)!;
      const created: IssueItem = {
        id: `issue-${world.issues.length + 1}`,
        organizationId: world.user.organizationId,
        taskId,
        reporterId: world.user.id,
        resolverId: null,
        title: String(body?.title),
        description: String(body?.description),
        priority: (body?.priority as IssueItem['priority']) ?? 'HIGH',
        status: 'OPEN',
        resolutionDetails: null,
        reportedAt: '2026-12-18T10:00:00.000Z',
        resolvedAt: null,
        createdAt: '2026-12-18T10:00:00.000Z',
        updatedAt: '2026-12-18T10:00:00.000Z',
        task: {
          id: task.id,
          title: task.title,
          status: 'BLOCKED',
          assigneeId: task.assigneeId,
          creatorId: task.creatorId,
        },
        reporter: {
          id: world.user.id,
          firstName: world.user.firstName,
          lastName: world.user.lastName,
          email: world.user.email,
          role: world.user.role,
        },
        resolver: null,
      };
      world.issues = [created, ...world.issues];
      world.tasks = world.tasks.map((t) =>
        t.id === taskId ? { ...t, status: 'BLOCKED', version: t.version + 1 } : t
      );
      return jsonResponse(201, { status: 'success', data: { issue: created } });
    }

    // RESOLVE ISSUE
    if (url.match(/\/issues\/[^/]+\/resolve$/) && method === 'PUT') {
      const issueId = url.split('/').slice(-2)[0];
      world.issues = world.issues.map((i) =>
        i.id === issueId
          ? {
              ...i,
              status: (body?.status as IssueItem['status']) ?? 'RESOLVED',
              resolutionDetails: String(body?.resolutionDetails),
              resolvedAt: '2026-12-18T11:00:00.000Z',
              resolverId: world.user.id,
              resolver: {
                id: world.user.id,
                firstName: world.user.firstName,
                lastName: world.user.lastName,
                email: world.user.email,
                role: world.user.role,
              },
              task: { ...i.task, status: 'IN_PROGRESS' },
            }
          : i
      );
      return jsonResponse(200, {
        status: 'success',
        data: { issue: world.issues.find((i) => i.id === issueId) },
      });
    }

    // LIST ISSUES
    if (url.includes('/issues') && method === 'GET') {
      if (world.failIssuesList) {
        return jsonResponse(500, {
          status: 'error',
          statusCode: 500,
          message: 'Issues service temporarily unavailable',
        });
      }
      const query = new URLSearchParams(url.split('?')[1] ?? '');
      const status = query.get('status');
      const items = status ? world.issues.filter((i) => i.status === status) : world.issues;
      return jsonResponse(200, {
        status: 'success',
        data: {
          items,
          pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 },
        },
      });
    }

    // TASK DETAIL
    if (url.match(/\/tasks\/[^/?]+$/) && method === 'GET') {
      const taskId = url.split('/').pop()!;
      const task = world.tasks.find((t) => t.id === taskId);
      if (!task) {
        return jsonResponse(404, { status: 'error', statusCode: 404, message: 'Task not found' });
      }
      return jsonResponse(200, { status: 'success', data: { task } });
    }

    // CREATE TASK
    if (url.endsWith('/tasks') && method === 'POST') {
      const wf = world.workflows.find((w) => w.id === body?.workflowId) ?? world.workflows[0];
      const stage =
        wf.stages.find((s) => s.id === body?.currentStageId) ??
        wf.stages.find((s) => s.isInitial) ??
        wf.stages[0];
      const created: TaskDetail = {
        id: `task-${world.tasks.length + 1}`,
        organizationId: world.user.organizationId,
        projectId: (body?.projectId as string | null) ?? null,
        workflowId: wf.id,
        currentStageId: stage.id,
        assigneeId: (body?.assigneeId as string | null) ?? null,
        creatorId: world.user.id,
        title: String(body?.title),
        description: (body?.description as string | null) ?? null,
        priority: (body?.priority as TaskDetail['priority']) ?? 'MEDIUM',
        status: (body?.status as TaskDetail['status']) ?? 'TODO',
        dueDate: (body?.dueDate as string | null) ?? null,
        estimatedHours: (body?.estimatedHours as number | null) ?? null,
        actualHours: null,
        tags: (body?.tags as string | null) ?? null,
        version: 1,
        createdAt: '2026-12-18T09:00:00.000Z',
        updatedAt: '2026-12-18T09:00:00.000Z',
        project: null,
        currentStage: stage,
        assignee: null,
        creator: {
          id: world.user.id,
          firstName: world.user.firstName,
          lastName: world.user.lastName,
          email: world.user.email,
          role: world.user.role,
        },
        _count: { attachments: 0, issues: 0, approvals: 0 },
        workflow: { id: wf.id, name: wf.name, stages: wf.stages },
        attachments: [],
        issues: [],
        approvals: [],
        activityLogs: [],
      };
      world.tasks = [created, ...world.tasks];
      return jsonResponse(201, { status: 'success', data: { task: created } });
    }

    // UPDATE TASK (optimistic version check)
    if (url.match(/\/tasks\/[^/?]+$/) && method === 'PUT') {
      const taskId = url.split('/').pop()!;
      const existing = world.tasks.find((t) => t.id === taskId)!;

      if (world.simulateVersionConflictOnce) {
        world.simulateVersionConflictOnce = false;
        world.tasks = world.tasks.map((t) =>
          t.id === taskId ? { ...t, version: t.version + 1 } : t
        );
        return jsonResponse(409, {
          status: 'error',
          statusCode: 409,
          message: 'Task was updated concurrently. Please refresh and retry.',
        });
      }

      if (body?.version !== existing.version) {
        return jsonResponse(409, {
          status: 'error',
          statusCode: 409,
          message: 'Task was updated concurrently. Please refresh and retry.',
        });
      }

      const wf = world.workflows.find((w) => w.id === existing.workflowId) ?? existing.workflow;
      const nextStage = body?.currentStageId
        ? wf.stages.find((s) => s.id === body.currentStageId) ?? existing.currentStage
        : existing.currentStage;

      const updated: TaskDetail = {
        ...existing,
        title: String(body?.title ?? existing.title),
        status: (body?.status as TaskDetail['status']) ?? existing.status,
        priority: (body?.priority as TaskDetail['priority']) ?? existing.priority,
        currentStageId: nextStage?.id ?? existing.currentStageId,
        currentStage: nextStage ?? existing.currentStage,
        version: existing.version + 1,
      };
      world.tasks = world.tasks.map((t) => (t.id === taskId ? updated : t));
      return jsonResponse(200, { status: 'success', data: { task: updated } });
    }

    // DELETE TASK
    if (url.match(/\/tasks\/[^/?]+$/) && method === 'DELETE') {
      const taskId = url.split('/').pop()!;
      world.tasks = world.tasks.filter((t) => t.id !== taskId);
      return jsonResponse(200, { status: 'success', data: { deleted: true } });
    }

    // LIST TASKS
    if (url.includes('/tasks') && method === 'GET') {
      const query = new URLSearchParams(url.split('?')[1] ?? '');
      const status = query.get('status');
      const search = query.get('search')?.toLowerCase();
      let items = [...world.tasks];
      if (status) items = items.filter((t) => t.status === status);
      if (search) items = items.filter((t) => t.title.toLowerCase().includes(search));
      return jsonResponse(200, {
        status: 'success',
        data: {
          items,
          pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 },
        },
      });
    }

    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  return { spy, calls };
}

function makeDefaultWorkflow(organizationId: string): WorkflowSummary {
  return {
    id: 'wf-1',
    organizationId,
    departmentId: null,
    name: 'Field Inspection Flow',
    description: null,
    isActive: true,
    isTemplate: false,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
    department: null,
    stages: [
      {
        id: 'st-1',
        workflowId: 'wf-1',
        name: 'Backlog',
        description: null,
        orderIndex: 1,
        color: '#64748B',
        isInitial: true,
        isFinal: false,
        requiresApproval: false,
      },
      {
        id: 'st-2',
        workflowId: 'wf-1',
        name: 'In Review',
        description: null,
        orderIndex: 2,
        color: '#C88A2E',
        isInitial: false,
        isFinal: true,
        requiresApproval: true,
      },
    ],
    _count: { tasks: 1 },
  };
}

function makeDefaultTask(user: AuthUser, wf: WorkflowSummary): TaskDetail {
  return {
    id: 'task-1',
    organizationId: user.organizationId,
    projectId: null,
    workflowId: wf.id,
    currentStageId: 'st-1',
    assigneeId: user.id,
    creatorId: user.id,
    title: 'Inspect Relay Cabinet',
    description: 'Check bay 4 thermal breaker tolerances.',
    priority: 'MEDIUM',
    status: 'IN_PROGRESS',
    dueDate: '2026-12-24T00:00:00.000Z',
    estimatedHours: 4,
    actualHours: 2,
    tags: 'Field',
    version: 1,
    createdAt: '2026-12-17T08:00:00.000Z',
    updatedAt: '2026-12-17T08:00:00.000Z',
    project: null,
    currentStage: wf.stages[0],
    assignee: {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
    },
    creator: {
      id: user.id,
      firstName: user.firstName,
      lastName: user.lastName,
      email: user.email,
      role: user.role,
    },
    _count: { attachments: 0, issues: 0, approvals: 0 },
    workflow: { id: wf.id, name: wf.name, stages: wf.stages },
    attachments: [],
    issues: [],
    approvals: [],
    activityLogs: [],
  };
}

async function renderAuthenticatedRoute(initialPath: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'batch2-access-token',
    refreshToken: 'batch2-refresh-token',
  });
  const queryClient = createAppQueryClient();
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>
  );
}

describe('Phase 8 Batch 2 — Tasks, Attachments & Issues', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('enforces EMPLOYEE task restrictions (no priority/stage/assignee/delete) and prevents forbidden fields on PUT', async () => {
    const user = userEvent.setup();
    const employee = makeAuthUser({ id: 'emp-1', role: 'EMPLOYEE', firstName: 'Grace', lastName: 'Hopper' });
    const wf = makeDefaultWorkflow(employee.organizationId);
    const task = makeDefaultTask(employee, wf);

    const backend = createBatch2MockBackend({
      user: employee,
      users: [],
      projects: [],
      workflows: [wf],
      tasks: [task],
      issues: [],
    });

    await renderAuthenticatedRoute('/tasks');

    expect(
      (await screen.findAllByText('Inspect Relay Cabinet', {}, { timeout: 5000 })).length
    ).toBeGreaterThan(0);
    // Delete button hidden for EMPLOYEE and /users is never called
    expect(screen.queryByRole('button', { name: /delete inspect relay cabinet/i })).not.toBeInTheDocument();
    expect(backend.calls.some((c) => c.url.includes('/users'))).toBe(false);

    // Edit modal enforces employee locks
    await user.click(screen.getAllByRole('button', { name: /edit inspect relay cabinet/i })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText(/employee restrictions active/i)).toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/priority/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/workflow stage/i)).not.toBeInTheDocument();
    expect(within(dialog).queryByLabelText(/assignee/i)).not.toBeInTheDocument();

    const titleInput = within(dialog).getByLabelText(/task title/i);
    await user.clear(titleInput);
    await user.click(within(dialog).getByRole('button', { name: /save task/i }));
    expect(
      await within(dialog).findByText(/task title must be at least 2 characters/i)
    ).toBeInTheDocument();

    await user.type(titleInput, 'Inspect Relay Cabinet Updated');
    await user.click(within(dialog).getByRole('button', { name: /save task/i }));

    await waitFor(() => {
      const putCall = backend.calls.find(
        (c) => c.method === 'PUT' && c.url.endsWith(`/tasks/${task.id}`)
      );
      expect(putCall).toBeDefined();
      const sent = putCall!.body as Record<string, unknown>;
      expect(sent.version).toBe(1);
      expect(sent.priority).toBeUndefined();
      expect(sent.assigneeId).toBeUndefined();
      expect(sent.currentStageId).toBeUndefined();
      expect(sent.workflowId).toBeUndefined();
    });
  });

  it('supports MANAGER task creation, search/status filtering, optimistic 409 conflict reload recovery, and org isolation', async () => {
    const user = userEvent.setup();
    const managerA = makeAuthUser({
      role: 'MANAGER',
      organizationId: 'org-a',
      organization: { id: 'org-a', name: 'Org Alpha', slug: 'org-a', timezone: 'UTC', logoUrl: null },
    });
    const wf = makeDefaultWorkflow('org-a');
    const task = makeDefaultTask(managerA, wf);

    const backend = createBatch2MockBackend({
      user: managerA,
      users: [{ ...managerA, department: null }],
      projects: [],
      workflows: [wf],
      tasks: [task],
      issues: [],
      simulateVersionConflictOnce: true,
    });

    const mgrView = await renderAuthenticatedRoute('/tasks');
    expect(
      (await screen.findAllByText('Inspect Relay Cabinet', {}, { timeout: 5000 })).length
    ).toBeGreaterThan(0);

    // Search & filter sends backend query params
    await user.type(screen.getByLabelText(/search tasks/i), 'Relay');
    await user.selectOptions(screen.getByLabelText(/filter tasks by status/i), 'IN_PROGRESS');
    await waitFor(() => {
      expect(
        backend.calls.some(
          (c) => c.url.includes('/tasks?') && c.url.includes('search=Relay') && c.url.includes('status=IN_PROGRESS')
        )
      ).toBe(true);
    });

    // Trigger 409 version conflict on edit, click Reload Latest Version, and re-submit v2
    await user.click(screen.getAllByRole('button', { name: /edit inspect relay cabinet/i })[0]);
    const dialog = await screen.findByRole('dialog');
    await user.selectOptions(within(dialog).getByLabelText(/priority/i), 'URGENT');
    await user.click(within(dialog).getByRole('button', { name: /save task \(v1\)/i }));

    expect(
      await within(dialog).findByText(/optimistic lock \/ state conflict \(409\)/i)
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /reload latest version/i }));
    expect(
      await within(dialog).findByRole('button', { name: /save task \(v2\)/i })
    ).toBeInTheDocument();

    await user.selectOptions(within(dialog).getByLabelText(/priority/i), 'URGENT');
    await user.click(within(dialog).getByRole('button', { name: /save task \(v2\)/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Clear search/status filters then create a new task
    await user.clear(screen.getByLabelText(/search tasks/i));
    await user.selectOptions(screen.getByLabelText(/filter tasks by status/i), 'ALL');

    await user.click(screen.getByRole('button', { name: /new task/i }));
    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText(/task title/i), 'Calibrate Sensor Array');
    await user.click(within(createDialog).getByRole('button', { name: /create task/i }));
    expect((await screen.findAllByText('Calibrate Sensor Array')).length).toBeGreaterThan(0);

    mgrView.unmount();
    backend.spy.mockRestore();

    // Org Beta isolation: does not see Org Alpha tasks
    const managerB = makeAuthUser({
      id: 'mgr-b',
      role: 'MANAGER',
      organizationId: 'org-b',
      organization: { id: 'org-b', name: 'Org Beta', slug: 'org-b', timezone: 'UTC', logoUrl: null },
    });
    const wfB = makeDefaultWorkflow('org-b');
    createBatch2MockBackend({
      user: managerB,
      users: [],
      projects: [],
      workflows: [wfB],
      tasks: [{ ...makeDefaultTask(managerB, wfB), id: 'task-b', title: 'Beta Telemetry Check' }],
      issues: [],
    });

    await renderAuthenticatedRoute('/tasks');
    expect((await screen.findAllByText('Beta Telemetry Check')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Calibrate Sensor Array')).not.toBeInTheDocument();
  });

  it('validates attachments (disallowed types & 5MB limit), retries failed uploads, and downloads with Bearer auth + 401 refresh', async () => {
    // 1. Unit checks for schema validator: disallowed ext, mime mismatch, 5 MB limit
    const exeFile = new File(['MZ'], 'payload.exe', { type: 'application/x-msdownload' });
    expect(validateAttachmentFile(exeFile).valid).toBe(false);

    const oversizedPdf = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'huge.pdf', {
      type: 'application/pdf',
    });
    expect(validateAttachmentFile(oversizedPdf).error).toMatch(/5 mb/i);

    const validTxt = new File(['all readings normal'], 'relay-report.txt', {
      type: 'text/plain',
    });
    expect(validateAttachmentFile(validTxt).valid).toBe(true);

    // 2. HTTP UI integration: TaskDetailModal upload failure -> Retry -> authenticated download
    const user = userEvent.setup({ applyAccept: false });
    const manager = makeAuthUser({ role: 'MANAGER' });
    const wf = makeDefaultWorkflow(manager.organizationId);
    const task = makeDefaultTask(manager, wf);

    const backend = createBatch2MockBackend({
      user: manager,
      users: [{ ...manager, department: null }],
      projects: [],
      workflows: [wf],
      tasks: [task],
      issues: [],
      failAttachmentUploadOnce: true,
    });

    const createObjectUrlSpy = vi.fn(() => 'blob:mock-download');
    const revokeObjectUrlSpy = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { writable: true, value: createObjectUrlSpy });
    Object.defineProperty(URL, 'revokeObjectURL', { writable: true, value: revokeObjectUrlSpy });

    await renderAuthenticatedRoute('/tasks');
    const inspectBtns = await screen.findAllByRole('button', { name: /inspect/i });
    await user.click(inspectBtns[0]);

    const detailDialog = await screen.findByRole('dialog');
    expect(await within(detailDialog).findByText(/private attachments/i)).toBeInTheDocument();

    // Disallowed file rejected client-side without upload API call
    const fileInput = within(detailDialog).getByLabelText(/choose attachment file/i) as HTMLInputElement;
    await user.upload(fileInput, exeFile);
    expect(await within(detailDialog).findByText(/unsupported file type/i)).toBeInTheDocument();
    expect(backend.calls.some((c) => c.url.includes('/attachments') && c.method === 'POST')).toBe(false);

    // Upload valid TXT: first fails with 500, then succeeds on Retry Upload
    await user.upload(fileInput, validTxt);
    await user.click(within(detailDialog).getByRole('button', { name: /upload file/i }));
    expect(
      await within(detailDialog).findByText(/storage subsystem temporarily unavailable/i)
    ).toBeInTheDocument();

    await user.click(within(detailDialog).getByRole('button', { name: /retry upload/i }));
    expect(await within(detailDialog).findByText('relay-report.txt')).toBeInTheDocument();

    // Authenticated download invokes Bearer request
    await user.click(within(detailDialog).getByRole('button', { name: /download relay-report\.txt/i }));
    await waitFor(() => {
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
    });

    // 3. Verify apiClient.getBlob performs single-flight 401 refresh before downloading binary attachment
    const store = new SessionTokenStore(new MemoryStorageAdapter());
    await store.setTokens({ accessToken: 'expired-token', refreshToken: 'refresh-1' });
    const mockFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/auth/refresh')) {
        return jsonResponse(200, {
          status: 'success',
          data: { user: manager, accessToken: 'fresh-token', refreshToken: 'refresh-2' },
        });
      }
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      if (auth !== 'Bearer fresh-token') {
        return jsonResponse(401, { status: 'error', statusCode: 401, message: 'Expired' });
      }
      return new Response('secure-bytes', {
        status: 200,
        headers: {
          'Content-Type': 'text/plain',
          'Content-Disposition': "attachment; filename*=UTF-8''secure.txt",
        },
      });
    });
    const client = createApiClient({
      baseUrl: '/api/v1',
      tokenStore: store,
      fetchFn: mockFetch as unknown as typeof fetch,
    });
    const downloaded = await client.getBlob('/tasks/task-1/attachments/att-1');
    expect(downloaded.fileName).toBe('secure.txt');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('supports Issues error/retry, creation, EMPLOYEE read-only resolution bounds, and MANAGER-only resolution', async () => {
    const user = userEvent.setup();
    const employee = makeAuthUser({ id: 'emp-1', role: 'EMPLOYEE', firstName: 'Grace', lastName: 'Hopper' });
    const wf = makeDefaultWorkflow(employee.organizationId);
    const task = makeDefaultTask(employee, wf);

    const world: Batch2World = {
      user: employee,
      users: [],
      projects: [],
      workflows: [wf],
      tasks: [task],
      issues: [],
      failIssuesList: true,
    };
    const backend = createBatch2MockBackend(world);

    const empView = await renderAuthenticatedRoute('/issues');
    const errAlert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(within(errAlert).getByText(/issues service temporarily unavailable/i)).toBeInTheDocument();

    world.failIssuesList = false;
    await user.click(within(errAlert).getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no matching issues found/i)).toBeInTheDocument();
    expect(screen.getByText(/only managers and administrators can resolve/i)).toBeInTheDocument();

    // Employee reports a new issue
    await user.click(screen.getByRole('button', { name: /report issue/i }));
    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText(/issue title/i), 'Padlock Jammed at Gate 2');
    await user.type(within(createDialog).getByLabelText(/description/i), 'Maintenance key broken.');
    await user.click(within(createDialog).getByRole('button', { name: /submit blocker/i }));

    expect(await screen.findByText('Padlock Jammed at Gate 2')).toBeInTheDocument();
    // Employee must NOT see Resolve action button
    expect(screen.queryByRole('button', { name: /resolve padlock jammed at gate 2/i })).not.toBeInTheDocument();

    empView.unmount();
    backend.spy.mockRestore();

    // Manager logs in for the same org and resolves the open issue
    const manager = makeAuthUser({ id: 'mgr-1', role: 'MANAGER' });
    world.user = manager;
    const mgrBackend = createBatch2MockBackend(world);

    await renderAuthenticatedRoute('/issues');
    expect(await screen.findByText('Padlock Jammed at Gate 2')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /resolve padlock jammed at gate 2/i }));
    const resolveDialog = await screen.findByRole('dialog');

    await user.click(within(resolveDialog).getByRole('button', { name: /confirm resolution/i }));
    expect(
      await within(resolveDialog).findByText(/resolution details must be at least 2 characters/i)
    ).toBeInTheDocument();

    await user.type(within(resolveDialog).getByLabelText(/resolution details/i), 'Replaced padlock and issued spare key.');
    await user.click(within(resolveDialog).getByRole('button', { name: /confirm resolution/i }));

    await waitFor(() => {
      expect(
        mgrBackend.calls.some((c) => c.method === 'PUT' && c.url.includes('/resolve'))
      ).toBe(true);
    });
    expect((await screen.findAllByText('RESOLVED')).length).toBeGreaterThanOrEqual(2);
  });
});
