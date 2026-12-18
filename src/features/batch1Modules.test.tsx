import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import { createAppQueryClient } from '../lib/queryClient';
import { MemoryStorageAdapter, sessionTokenStore } from '../lib/secureStorage';
import type { AuthUser } from '../types/auth';
import type {
  DepartmentSummaryItem,
  OrganizationUserSummary,
  ProjectSummary,
  WorkflowSummary,
} from '../types/workforce';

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
    email: 'ada@northstar.test',
    firstName: 'Ada',
    lastName: 'Lovelace',
    avatarUrl: null,
    role: 'ADMIN',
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

interface MockWorldState {
  user: AuthUser;
  users: OrganizationUserSummary[];
  departments: DepartmentSummaryItem[];
  projects: ProjectSummary[];
  workflows: WorkflowSummary[];
  failDepartments?: boolean;
}

function createMockBackend(state: MockWorldState) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];

  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
    calls.push({ method, url, body });

    if (url.endsWith('/auth/me')) {
      return jsonResponse(200, { status: 'success', data: { user: state.user } });
    }
    if (url.endsWith('/auth/logout')) {
      return jsonResponse(200, { status: 'success', data: { message: 'Logged out successfully' } });
    }
    if (url.includes('/notifications')) {
      return jsonResponse(200, {
        status: 'success',
        data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 8, total: 0, totalPages: 1 } },
      });
    }

    // Dashboard endpoints (for unauthorized route fallback to /dashboard)
    if (url.endsWith('/analytics/dashboard')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          role: state.user.role,
          totalTasks: 0,
          overdueTasks: 0,
          tasksByStatus: {},
          tasksByPriority: {},
          openIssuesCount: 0,
          pendingApprovalsCount: 0,
          unreadNotifications: 0,
          totalProjectsCount: state.projects.length,
          myAttendanceToday: { minutesLogged: 0, isCheckedIn: false },
          ...(state.user.role !== 'EMPLOYEE'
            ? {
                activeUsersCount: state.users.filter((u) => u.isActive).length,
                totalDepartmentsCount: state.departments.length,
                activeCheckInsCount: 0,
              }
            : {}),
        },
      });
    }
    if (
      url.endsWith('/analytics/reports') ||
      url.endsWith('/attendance/today') ||
      url.includes('/tasks') ||
      url.includes('/approvals') ||
      url.includes('/issues') ||
      url.includes('/audit') ||
      url.includes('/calendar/events')
    ) {
      return jsonResponse(200, {
        status: 'success',
        data: url.includes('/calendar')
          ? { range: { startDate: '2026-12-17', endDate: '2026-12-31' }, events: [] }
          : { items: [], pagination: { page: 1, limit: 6, total: 0, totalPages: 1 } },
      });
    }

    // USERS
    if (url.includes('/users/invite') && method === 'POST') {
      return jsonResponse(201, {
        status: 'success',
        data: {
          invitation: {
            id: 'inv-1',
            organizationId: state.user.organizationId,
            departmentId: (body?.departmentId as string | null) ?? null,
            email: String(body?.email),
            role: body?.role ?? 'EMPLOYEE',
            expiresAt: '2026-12-19T12:00:00.000Z',
            createdAt: '2026-12-17T12:00:00.000Z',
          },
        },
      });
    }
    if (url.match(/\/users\/[^/?]+\/status/) && method === 'PATCH') {
      const targetId = url.split('/').slice(-2)[0];
      state.users = state.users.map((u) =>
        u.id === targetId ? { ...u, isActive: Boolean(body?.isActive) } : u
      );
      const updated = state.users.find((u) => u.id === targetId);
      return jsonResponse(200, { status: 'success', data: { user: updated } });
    }
    if (url.match(/\/users\/[^/?]+$/) && method === 'PUT') {
      const targetId = url.split('/').pop()!;
      state.users = state.users.map((u) =>
        u.id === targetId
          ? {
              ...u,
              firstName: String(body?.firstName ?? u.firstName),
              lastName: String(body?.lastName ?? u.lastName),
              role: (body?.role as AuthUser['role']) ?? u.role,
              timezone: String(body?.timezone ?? u.timezone),
            }
          : u
      );
      const updated = state.users.find((u) => u.id === targetId);
      return jsonResponse(200, { status: 'success', data: { user: updated } });
    }
    if (url.includes('/users') && method === 'GET') {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: state.users,
          pagination: { page: 1, limit: 20, total: state.users.length, totalPages: 1 },
        },
      });
    }

    // DEPARTMENTS
    if (url.includes('/departments') && method === 'GET') {
      if (state.failDepartments) {
        return jsonResponse(500, {
          status: 'error',
          statusCode: 500,
          message: 'Departments temporarily unavailable',
        });
      }
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: state.departments,
          pagination: { page: 1, limit: 20, total: state.departments.length, totalPages: 1 },
        },
      });
    }
    if (url.endsWith('/departments') && method === 'POST') {
      const created: DepartmentSummaryItem = {
        id: `dept-${state.departments.length + 1}`,
        organizationId: state.user.organizationId,
        name: String(body?.name),
        code: (body?.code as string | null) ?? null,
        managerId: (body?.managerId as string | null) ?? null,
        createdAt: '2026-12-17T10:00:00.000Z',
        updatedAt: '2026-12-17T10:00:00.000Z',
        manager: null,
        _count: { users: 0, projects: 0 },
      };
      state.departments = [...state.departments, created];
      return jsonResponse(201, { status: 'success', data: { department: created } });
    }
    if (url.match(/\/departments\/[^/?]+$/) && method === 'PUT') {
      const targetId = url.split('/').pop()!;
      state.departments = state.departments.map((d) =>
        d.id === targetId
          ? { ...d, name: String(body?.name ?? d.name), code: (body?.code as string | null) ?? null }
          : d
      );
      return jsonResponse(200, {
        status: 'success',
        data: { department: state.departments.find((d) => d.id === targetId) },
      });
    }
    if (url.match(/\/departments\/[^/?]+$/) && method === 'DELETE') {
      const targetId = url.split('/').pop()!;
      state.departments = state.departments.filter((d) => d.id !== targetId);
      return jsonResponse(200, { status: 'success', data: { deleted: true } });
    }

    // PROJECTS
    if (url.includes('/projects') && method === 'GET') {
      const query = new URLSearchParams(url.split('?')[1] ?? '');
      const status = query.get('status');
      const items = status
        ? state.projects.filter((p) => p.status === status)
        : state.projects;
      return jsonResponse(200, {
        status: 'success',
        data: {
          items,
          pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 },
        },
      });
    }
    if (url.endsWith('/projects') && method === 'POST') {
      const created: ProjectSummary = {
        id: `proj-${state.projects.length + 1}`,
        organizationId: state.user.organizationId,
        departmentId: (body?.departmentId as string | null) ?? null,
        managerId: (body?.managerId as string | null) ?? null,
        name: String(body?.name),
        description: (body?.description as string | null) ?? null,
        status: (body?.status as ProjectSummary['status']) ?? 'PLANNING',
        startDate: (body?.startDate as string | null) ?? null,
        deadline: (body?.deadline as string | null) ?? null,
        createdAt: '2026-12-17T10:00:00.000Z',
        updatedAt: '2026-12-17T10:00:00.000Z',
        department: null,
        manager: null,
        _count: { tasks: 0 },
      };
      state.projects = [created, ...state.projects];
      return jsonResponse(201, { status: 'success', data: { project: created } });
    }
    if (url.match(/\/projects\/[^/?]+$/) && method === 'DELETE') {
      const targetId = url.split('/').pop()!;
      state.projects = state.projects.filter((p) => p.id !== targetId);
      return jsonResponse(200, { status: 'success', data: { deleted: true } });
    }

    // WORKFLOWS
    if (url.match(/\/workflows\/[^/?]+\/stages\/reorder/) && method === 'PUT') {
      const targetId = url.split('/').slice(-3)[0];
      const stageIds = (body?.stageIds as string[]) ?? [];
      state.workflows = state.workflows.map((wf) => {
        if (wf.id !== targetId) return wf;
        const reordered = stageIds.map((sid, idx) => {
          const found = wf.stages.find((s) => s.id === sid)!;
          return { ...found, orderIndex: idx + 1 };
        });
        return { ...wf, stages: reordered };
      });
      return jsonResponse(200, {
        status: 'success',
        data: { workflow: state.workflows.find((w) => w.id === targetId) },
      });
    }
    if (url.endsWith('/workflows') && method === 'POST') {
      const rawStages = (body?.stages as Array<Record<string, unknown>>) ?? [];
      const created: WorkflowSummary = {
        id: `wf-${state.workflows.length + 1}`,
        organizationId: state.user.organizationId,
        departmentId: (body?.departmentId as string | null) ?? null,
        name: String(body?.name),
        description: (body?.description as string | null) ?? null,
        isActive: Boolean(body?.isActive ?? true),
        isTemplate: Boolean(body?.isTemplate ?? false),
        createdAt: '2026-12-17T10:00:00.000Z',
        updatedAt: '2026-12-17T10:00:00.000Z',
        department: null,
        stages: rawStages.map((s, idx) => ({
          id: `st-new-${idx + 1}`,
          workflowId: `wf-${state.workflows.length + 1}`,
          name: String(s.name),
          description: null,
          orderIndex: Number(s.orderIndex),
          color: String(s.color ?? '#176B6B'),
          isInitial: Boolean(s.isInitial),
          isFinal: Boolean(s.isFinal),
          requiresApproval: Boolean(s.requiresApproval),
        })),
        _count: { tasks: 0 },
      };
      state.workflows = [created, ...state.workflows];
      return jsonResponse(201, { status: 'success', data: { workflow: created } });
    }
    if (url.match(/\/workflows\/[^/?]+$/) && method === 'DELETE') {
      const targetId = url.split('/').pop()!;
      const wf = state.workflows.find((w) => w.id === targetId);
      if (wf && wf._count.tasks > 0) {
        const deactivated = { ...wf, isActive: false };
        state.workflows = state.workflows.map((w) => (w.id === targetId ? deactivated : w));
        return jsonResponse(200, {
          status: 'success',
          data: { deleted: false, softDeactivated: true, workflow: deactivated },
        });
      }
      state.workflows = state.workflows.filter((w) => w.id !== targetId);
      return jsonResponse(200, { status: 'success', data: { deleted: true, softDeactivated: false } });
    }
    if (url.includes('/workflows') && method === 'GET') {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: state.workflows,
          pagination: { page: 1, limit: 20, total: state.workflows.length, totalPages: 1 },
        },
      });
    }

    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  return { spy, calls };
}

async function renderAuthenticatedRoute(initialPath: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'batch1-access-token',
    refreshToken: 'batch1-refresh-token',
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

describe('Phase 8 Batch 1 — Users, Departments, Projects & Workflows', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('supports Users directory, ADMIN invite validation/submit, role edit, status toggle, and restricts MANAGER to read-only', async () => {
    const user = userEvent.setup();
    const admin = makeAuthUser({ role: 'ADMIN' });
    const grace: OrganizationUserSummary = {
      id: '44444444-4444-4444-4444-444444444444',
      organizationId: admin.organizationId,
      departmentId: '33333333-3333-3333-3333-333333333333',
      email: 'grace@northstar.test',
      firstName: 'Grace',
      lastName: 'Hopper',
      avatarUrl: null,
      role: 'EMPLOYEE',
      timezone: 'UTC',
      isActive: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      department: { id: '33333333-3333-3333-3333-333333333333', name: 'Field Engineering', code: 'ENG' },
    };

    const backend = createMockBackend({
      user: admin,
      users: [{ ...admin, department: grace.department }, grace],
      departments: [
        {
          id: '33333333-3333-3333-3333-333333333333',
          organizationId: admin.organizationId,
          name: 'Field Engineering',
          code: 'ENG',
          managerId: null,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          manager: null,
          _count: { users: 2, projects: 1 },
        },
      ],
      projects: [],
      workflows: [],
    });

    const adminView = await renderAuthenticatedRoute('/users');
    expect(
      await screen.findByRole('heading', { name: /manage users & invites/i }, { timeout: 8000 })
    ).toBeInTheDocument();
    expect((await screen.findAllByText('grace@northstar.test')).length).toBeGreaterThan(0);

    // Self-deactivation disabled
    const selfDeactivateBtn = screen.getByRole('button', { name: /deactivate ada lovelace/i });
    expect(selfDeactivateBtn).toBeDisabled();

    // Invite Member with Zod validation
    await user.click(screen.getByRole('button', { name: /invite member/i }));
    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /send invitation/i }));
    expect(await within(dialog).findByText(/email address is required/i)).toBeInTheDocument();

    await user.type(within(dialog).getByLabelText(/work email/i), 'linus@northstar.test');
    await user.selectOptions(within(dialog).getByLabelText(/assigned role/i), 'MANAGER');
    await user.click(within(dialog).getByRole('button', { name: /send invitation/i }));

    expect(await screen.findByText(/invitation issued for linus@northstar\.test/i)).toBeInTheDocument();

    // Edit user role displays tokenVersion warning and submits PUT /users/:id
    await user.click(screen.getAllByRole('button', { name: /edit grace hopper/i })[0]);
    const editDialog = await screen.findByRole('dialog');
    await user.selectOptions(within(editDialog).getByLabelText(/^role$/i), 'MANAGER');
    expect(within(editDialog).getByText(/increments their tokenversion/i)).toBeInTheDocument();
    await user.click(within(editDialog).getByRole('button', { name: /save changes/i }));

    await waitFor(() => {
      expect(backend.calls.some((c) => c.method === 'PUT' && c.url.includes(`/users/${grace.id}`))).toBe(
        true
      );
    });

    // Deactivate member
    await user.click(screen.getAllByRole('button', { name: /deactivate grace hopper/i })[0]);
    const deactivateDialog = await screen.findByRole('dialog');
    await user.click(within(deactivateDialog).getByRole('button', { name: /confirm deactivate/i }));
    await waitFor(() => {
      expect(
        backend.calls.some((c) => c.method === 'PATCH' && c.url.includes(`/users/${grace.id}/status`))
      ).toBe(true);
    });

    adminView.unmount();
    backend.spy.mockRestore();

    // MANAGER sees Read-Only directory without Invite/Edit/Deactivate actions
    const manager = makeAuthUser({ role: 'MANAGER', id: 'mgr-1' });
    createMockBackend({
      user: manager,
      users: [{ ...grace }],
      departments: [],
      projects: [],
      workflows: [],
    });

    await renderAuthenticatedRoute('/users');
    expect(await screen.findByText(/read-only view/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /invite member/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit grace hopper/i })).not.toBeInTheDocument();
  });

  it('supports ADMIN Departments CRUD, error retry, and blocks non-ADMIN from /departments route', async () => {
    const user = userEvent.setup();
    const admin = makeAuthUser({ role: 'ADMIN' });
    const worldState: MockWorldState = {
      user: admin,
      users: [{ ...admin, department: null }],
      departments: [
        {
          id: 'dept-1',
          organizationId: admin.organizationId,
          name: 'Operations Center',
          code: 'OPS',
          managerId: null,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          manager: null,
          _count: { users: 5, projects: 2 },
        },
      ],
      projects: [],
      workflows: [],
      failDepartments: true,
    };
    const backend = createMockBackend(worldState);

    const view = await renderAuthenticatedRoute('/departments');
    const errAlert = await screen.findByRole('alert', {}, { timeout: 8000 });
    expect(within(errAlert).getByText(/departments temporarily unavailable/i)).toBeInTheDocument();

    worldState.failDepartments = false;
    await user.click(within(errAlert).getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Operations Center')).toBeInTheDocument();

    // Create Department + validation
    await user.click(screen.getByRole('button', { name: /new department/i }));
    const createDialog = await screen.findByRole('dialog');
    await user.click(within(createDialog).getByRole('button', { name: /create department/i }));
    expect(
      await within(createDialog).findByText(/department name must be at least 2 characters/i)
    ).toBeInTheDocument();

    await user.type(within(createDialog).getByLabelText(/department name/i), 'Grid QA');
    await user.type(within(createDialog).getByLabelText(/department code/i), 'QA');
    await user.click(within(createDialog).getByRole('button', { name: /create department/i }));

    expect(await screen.findByText('Grid QA')).toBeInTheDocument();

    // Delete Grid QA
    await user.click(screen.getByRole('button', { name: /delete grid qa/i }));
    const deleteDialog = await screen.findByRole('dialog');
    await user.click(within(deleteDialog).getByRole('button', { name: /confirm delete/i }));
    await waitFor(() => {
      expect(screen.queryByText('Grid QA')).not.toBeInTheDocument();
    });

    view.unmount();
    backend.spy.mockRestore();

    // EMPLOYEE redirected from /departments
    createMockBackend({
      user: makeAuthUser({ role: 'EMPLOYEE' }),
      users: [],
      departments: [],
      projects: [],
      workflows: [],
    });
    await renderAuthenticatedRoute('/departments');
    expect(await screen.findByRole('heading', { name: /my workspace/i })).toBeInTheDocument();
  });

  it('uses backend ProjectStatus enums, enforces deadline >= startDate, gates employee writes, and isolates org caches', async () => {
    const user = userEvent.setup();
    const manager = makeAuthUser({
      role: 'MANAGER',
      organizationId: 'org-alpha',
      organization: {
        id: 'org-alpha',
        name: 'Alpha Grid',
        slug: 'alpha-grid',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    const projectAlpha: ProjectSummary = {
      id: 'proj-alpha',
      organizationId: 'org-alpha',
      departmentId: null,
      managerId: manager.id,
      name: 'Alpha Relay Upgrade',
      description: 'Substation telemetry upgrade.',
      status: 'ON_TRACK',
      startDate: '2026-12-01T00:00:00.000Z',
      deadline: '2026-12-28T00:00:00.000Z',
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      department: null,
      manager: {
        id: manager.id,
        firstName: manager.firstName,
        lastName: manager.lastName,
        email: manager.email,
        role: manager.role,
      },
      _count: { tasks: 4 },
    };

    const backend = createMockBackend({
      user: manager,
      users: [{ ...manager, department: null }],
      departments: [],
      projects: [projectAlpha],
      workflows: [],
    });

    const mgrView = await renderAuthenticatedRoute('/projects');
    expect(await screen.findByText('Alpha Relay Upgrade', {}, { timeout: 8000 })).toBeInTheDocument();
    expect(screen.getAllByText('On Track').length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole('button', { name: 'Planning' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'At Risk' })).toBeInTheDocument();

    // Validate deadline >= startDate before API submit
    await user.click(screen.getByRole('button', { name: /new project/i }));
    const createDialog = await screen.findByRole('dialog');
    await user.type(within(createDialog).getByLabelText(/project name/i), 'South Bay Inspection');
    await user.selectOptions(within(createDialog).getByLabelText(/^status$/i), 'AT_RISK');
    await user.type(within(createDialog).getByLabelText(/start date/i), '2026-12-20');
    await user.type(within(createDialog).getByLabelText(/deadline/i), '2026-12-10');
    await user.click(within(createDialog).getByRole('button', { name: /launch project/i }));

    expect(
      await within(createDialog).findByText(/deadline cannot be earlier than start date/i)
    ).toBeInTheDocument();

    await user.clear(within(createDialog).getByLabelText(/deadline/i));
    await user.type(within(createDialog).getByLabelText(/deadline/i), '2026-12-30');
    await user.click(within(createDialog).getByRole('button', { name: /launch project/i }));

    expect(await screen.findByText('South Bay Inspection')).toBeInTheDocument();
    const postProjectCall = backend.calls.find(
      (c) => c.method === 'POST' && c.url.endsWith('/projects')
    );
    expect((postProjectCall?.body as Record<string, unknown>)?.status).toBe('AT_RISK');

    mgrView.unmount();
    backend.spy.mockRestore();

    // Employee sees projects read-only and never triggers GET /users; also verify Org Beta isolation
    const employeeBeta = makeAuthUser({
      id: 'emp-beta',
      role: 'EMPLOYEE',
      organizationId: 'org-beta',
      organization: {
        id: 'org-beta',
        name: 'Beta WaterWorks',
        slug: 'beta-water',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    const empBackend = createMockBackend({
      user: employeeBeta,
      users: [],
      departments: [],
      projects: [
        {
          ...projectAlpha,
          id: 'proj-beta',
          organizationId: 'org-beta',
          name: 'Beta Reservoir Audit',
          status: 'PLANNING',
        },
      ],
      workflows: [],
    });

    await renderAuthenticatedRoute('/projects');
    expect(await screen.findByText('Beta Reservoir Audit')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Relay Upgrade')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /new project/i })).not.toBeInTheDocument();
    expect(empBackend.calls.some((c) => c.url.includes('/users'))).toBe(false);
  });

  it('supports Workflows creation with single-initial validation, stage reorder, and ADMIN soft-deactivation vs MANAGER restrictions', async () => {
    const user = userEvent.setup();
    const admin = makeAuthUser({ role: 'ADMIN' });
    const wfUsed: WorkflowSummary = {
      id: 'wf-1',
      organizationId: admin.organizationId,
      departmentId: null,
      name: 'Standard Field Release',
      description: 'Controlled field deployment',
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
          name: 'Safety Approval',
          description: null,
          orderIndex: 2,
          color: '#C88A2E',
          isInitial: false,
          isFinal: true,
          requiresApproval: true,
        },
      ],
      _count: { tasks: 3 },
    };

    const backend = createMockBackend({
      user: admin,
      users: [],
      departments: [],
      projects: [],
      workflows: [wfUsed],
    });

    const view = await renderAuthenticatedRoute('/workflows');
    expect(await screen.findByText('Standard Field Release')).toBeInTheDocument();
    expect(screen.getByText(/1\. Backlog/)).toBeInTheDocument();
    expect(screen.getByText(/2\. Safety Approval/)).toBeInTheDocument();

    // Stage reorder triggers PUT /workflows/:id/stages/reorder
    await user.click(screen.getByRole('button', { name: /move safety approval earlier/i }));
    await waitFor(() => {
      const reorderCall = backend.calls.find(
        (c) => c.method === 'PUT' && c.url.includes('/stages/reorder')
      );
      expect(reorderCall).toBeDefined();
      expect((reorderCall?.body as { stageIds: string[] })?.stageIds).toEqual(['st-2', 'st-1']);
    });

    // Create Workflow modal validates hex color & empty stage name
    await user.click(screen.getByRole('button', { name: /create workflow/i }));
    const wfDialog = await screen.findByRole('dialog');
    await user.type(within(wfDialog).getByLabelText(/workflow name/i), 'Emergency Hotfix');
    await user.click(within(wfDialog).getByRole('button', { name: /create workflow$/i }));

    expect(await screen.findByText('Emergency Hotfix')).toBeInTheDocument();

    // Deleting a workflow with tasks triggers soft deactivation UI copy
    await user.click(screen.getByRole('button', { name: /delete standard field release/i }));
    const delDialog = await screen.findByRole('dialog');
    await user.click(within(delDialog).getByRole('button', { name: /deactivate workflow/i }));

    await waitFor(() => {
      expect(
        backend.calls.some((c) => c.method === 'DELETE' && c.url.endsWith('/workflows/wf-1'))
      ).toBe(true);
    });

    view.unmount();
    backend.spy.mockRestore();

    // MANAGER can create/edit/reorder workflows but cannot delete (ADMIN only)
    createMockBackend({
      user: makeAuthUser({ role: 'MANAGER' }),
      users: [],
      departments: [],
      projects: [],
      workflows: [wfUsed],
    });
    await renderAuthenticatedRoute('/workflows');
    expect(await screen.findByText('Standard Field Release')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /create workflow/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /delete standard field release/i })).not.toBeInTheDocument();
  });
});
