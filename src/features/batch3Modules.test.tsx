import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import { createAppQueryClient } from '../lib/queryClient';
import { MemoryStorageAdapter, sessionTokenStore } from '../lib/secureStorage';
import type { AuthUser } from '../types/auth';
import type {
  ApprovalItem,
  AttendanceHistoryItem,
  OrganizationUserSummary,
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

interface Batch3World {
  user: AuthUser;
  users: OrganizationUserSummary[];
  approvals: ApprovalItem[];
  sessions: AttendanceHistoryItem[];
  failApprovalsList?: boolean;
  failAttendanceToday?: boolean;
  delayDecisionMs?: number;
}

function createBatch3MockBackend(world: Batch3World) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];

  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, url, body });

      if (url.endsWith('/auth/me')) {
        return jsonResponse(200, { status: 'success', data: { user: world.user } });
      }
      if (url.includes('/notifications')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            items: [],
            unreadCount: 0,
            pagination: { page: 1, limit: 8, total: 0, totalPages: 1 },
          },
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

      // Dashboard & fallback routes for EMPLOYEE redirect test
      if (url.endsWith('/analytics/dashboard')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            role: world.user.role,
            totalTasks: 0,
            overdueTasks: 0,
            tasksByStatus: {},
            tasksByPriority: {},
            openIssuesCount: 0,
            pendingApprovalsCount: 0,
            unreadNotifications: 0,
            totalProjectsCount: 0,
            myAttendanceToday: { minutesLogged: 0, isCheckedIn: false },
          },
        });
      }
      if (
        url.includes('/tasks') ||
        url.includes('/projects') ||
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

      // APPROVALS
      if (url.match(/\/approvals\/[^/]+\/decision$/) && method === 'PUT') {
        if (world.delayDecisionMs) {
          await new Promise((resolve) => setTimeout(resolve, world.delayDecisionMs));
        }
        const approvalId = url.split('/').slice(-2)[0];
        const existing = world.approvals.find((a) => a.id === approvalId);
        if (!existing || existing.status !== 'PENDING') {
          return jsonResponse(409, {
            status: 'error',
            statusCode: 409,
            message: 'Approval request has already been processed',
          });
        }
        const decision = body?.decision as 'APPROVED' | 'REJECTED';
        const updated: ApprovalItem = {
          ...existing,
          status: decision,
          comments: (body?.comments as string | null) ?? null,
          approverId: world.user.id,
          actionedAt: '2026-12-18T11:30:00.000Z',
          approver: {
            id: world.user.id,
            firstName: world.user.firstName,
            lastName: world.user.lastName,
            email: world.user.email,
            role: world.user.role,
          },
          task: {
            ...existing.task,
            status:
              decision === 'APPROVED'
                ? existing.stage.isFinal
                  ? 'COMPLETED'
                  : 'APPROVED'
                : 'IN_PROGRESS',
            version: existing.task.version + 1,
          },
        };
        world.approvals = world.approvals.map((a) => (a.id === approvalId ? updated : a));
        return jsonResponse(200, { status: 'success', data: { approval: updated } });
      }

      if (url.includes('/approvals') && method === 'GET') {
        if (world.failApprovalsList) {
          return jsonResponse(500, {
            status: 'error',
            statusCode: 500,
            message: 'Approvals queue temporarily unavailable',
          });
        }
        const query = new URLSearchParams(url.split('?')[1] ?? '');
        const status = query.get('status');
        const items = status ? world.approvals.filter((a) => a.status === status) : world.approvals;
        return jsonResponse(200, {
          status: 'success',
          data: {
            items,
            pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 },
          },
        });
      }

      // ATTENDANCE
      if (url.endsWith('/attendance/today') && method === 'GET') {
        if (world.failAttendanceToday) {
          return jsonResponse(500, {
            status: 'error',
            statusCode: 500,
            message: 'Attendance telemetry unavailable',
          });
        }
        const mySessions = world.sessions.filter((s) => s.userId === world.user.id);
        const openSession = mySessions.find((s) => s.checkOutAt === null) ?? null;
        const totalMinutesToday = mySessions.reduce((sum, s) => sum + (s.durationMinutes ?? 0), 0);
        return jsonResponse(200, {
          status: 'success',
          data: {
            localDate: '2026-12-18',
            timezone: world.user.timezone,
            isCheckedIn: openSession !== null,
            activeSession: openSession,
            sessions: mySessions,
            totalMinutesToday,
          },
        });
      }

      if (url.endsWith('/attendance/check-in') && method === 'POST') {
        const open = world.sessions.find(
          (s) => s.userId === world.user.id && s.checkOutAt === null
        );
        if (open) {
          return jsonResponse(409, {
            status: 'error',
            statusCode: 409,
            message: 'You are already checked in. Please check out first.',
          });
        }
        const created: AttendanceHistoryItem = {
          id: `att-${Date.now()}`,
          organizationId: world.user.organizationId,
          userId: world.user.id,
          checkInAt: '2026-12-18T08:00:00.000Z',
          checkOutAt: null,
          durationMinutes: null,
          timezone: String(body?.timezone ?? world.user.timezone ?? 'UTC'),
          notes: (body?.notes as string | null) ?? null,
          user: {
            id: world.user.id,
            firstName: world.user.firstName,
            lastName: world.user.lastName,
            email: world.user.email,
            role: world.user.role,
          },
        };
        world.sessions = [created, ...world.sessions];
        return jsonResponse(201, { status: 'success', data: { session: created } });
      }

      if (url.endsWith('/attendance/check-out') && method === 'POST') {
        const open = world.sessions.find(
          (s) => s.userId === world.user.id && s.checkOutAt === null
        );
        if (!open) {
          return jsonResponse(400, {
            status: 'error',
            statusCode: 400,
            message: 'No active check-in session found',
          });
        }
        const closed: AttendanceHistoryItem = {
          ...open,
          checkOutAt: '2026-12-18T12:15:00.000Z',
          durationMinutes: 255,
          notes: body?.notes !== undefined ? (body.notes as string | null) : open.notes,
        };
        world.sessions = world.sessions.map((s) => (s.id === open.id ? closed : s));
        return jsonResponse(200, { status: 'success', data: { session: closed } });
      }

      if (url.includes('/attendance/history') && method === 'GET') {
        const query = new URLSearchParams(url.split('?')[1] ?? '');
        const userFilter = query.get('userId');
        let items =
          world.user.role === 'EMPLOYEE'
            ? world.sessions.filter((s) => s.userId === world.user.id)
            : world.sessions;
        if (userFilter && world.user.role !== 'EMPLOYEE') {
          items = items.filter((s) => s.userId === userFilter);
        }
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

function makeApproval(overrides: Partial<ApprovalItem> = {}): ApprovalItem {
  return {
    id: 'appr-1',
    organizationId: 'org-alpha',
    taskId: 'task-1',
    stageId: 'stage-2',
    requesterId: 'emp-1',
    approverId: null,
    status: 'PENDING',
    comments: null,
    requestedAt: '2026-12-18T08:00:00.000Z',
    actionedAt: null,
    createdAt: '2026-12-18T08:00:00.000Z',
    updatedAt: '2026-12-18T08:00:00.000Z',
    task: {
      id: 'task-1',
      title: 'Valve Pressure Certification',
      status: 'IN_REVIEW',
      assigneeId: 'emp-1',
      version: 2,
    },
    stage: {
      id: 'stage-2',
      name: 'Safety Sign-Off',
      isFinal: true,
      requiresApproval: true,
    },
    requester: {
      id: 'emp-1',
      firstName: 'Grace',
      lastName: 'Hopper',
      email: 'grace@northstar.test',
      role: 'EMPLOYEE',
    },
    approver: null,
    ...overrides,
  };
}

async function renderAuthenticatedRoute(initialPath: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'batch3-access-token',
    refreshToken: 'batch3-refresh-token',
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

describe('Phase 8 Batch 3 — Approvals & Attendance', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('supports Approvals error/retry, detail inspection, rejection-reason validation, duplicate-submit guard, and Approve flow', async () => {
    const user = userEvent.setup();
    const manager = makeAuthUser({ role: 'MANAGER', organizationId: 'org-alpha' });
    const appr1 = makeApproval({ id: 'appr-1' });
    const appr2 = makeApproval({
      id: 'appr-2',
      taskId: 'task-2',
      task: {
        id: 'task-2',
        title: 'Relay Calibration Audit',
        status: 'IN_REVIEW',
        assigneeId: 'emp-1',
        version: 1,
      },
    });

    const world: Batch3World = {
      user: manager,
      users: [],
      approvals: [appr1, appr2],
      sessions: [],
      failApprovalsList: true,
      delayDecisionMs: 30,
    };
    const backend = createBatch3MockBackend(world);

    await renderAuthenticatedRoute('/approvals');
    const errAlert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(within(errAlert).getByText(/approvals queue temporarily unavailable/i)).toBeInTheDocument();

    world.failApprovalsList = false;
    await user.click(within(errAlert).getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Valve Pressure Certification')).toBeInTheDocument();

    // Detail view renders requester/task info
    await user.click(screen.getByRole('button', { name: /inspect approval for valve pressure/i }));
    const detailDialog = await screen.findByRole('dialog');
    expect(within(detailDialog).getByText(/task v2/i)).toBeInTheDocument();
    await user.click(within(detailDialog).getByRole('button', { name: /^close$/i }));

    // Reject requires comments >= 2 chars
    await user.click(screen.getByRole('button', { name: /reject relay calibration audit/i }));
    const rejectDialog = await screen.findByRole('dialog');
    await user.click(within(rejectDialog).getByRole('button', { name: /confirm rejection/i }));
    expect(
      await within(rejectDialog).findByText(/please provide a rejection reason/i)
    ).toBeInTheDocument();

    await user.type(
      within(rejectDialog).getByLabelText(/rejection reason/i),
      'Missing torque signature.'
    );
    await user.click(within(rejectDialog).getByRole('button', { name: /confirm rejection/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });

    // Switch filter to REJECTED and verify persisted item
    await user.click(screen.getByRole('button', { name: 'REJECTED' }));
    expect(await screen.findByText('Relay Calibration Audit')).toBeInTheDocument();
    expect(screen.getByText('Missing torque signature.')).toBeInTheDocument();

    // Switch back to PENDING and Approve appr-1 with double-click duplicate guard
    await user.click(screen.getByRole('button', { name: 'PENDING' }));
    await user.click(await screen.findByRole('button', { name: /approve valve pressure/i }));
    const approveDialog = await screen.findByRole('dialog');
    await user.dblClick(within(approveDialog).getByRole('button', { name: /confirm approval/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
    const approveCalls = backend.calls.filter(
      (c) => c.method === 'PUT' && c.url.includes('/approvals/appr-1/decision')
    );
    expect(approveCalls).toHaveLength(1);
  });

  it('redirects EMPLOYEE from /approvals and isolates Approvals cache across organizations', async () => {
    const emp = makeAuthUser({ id: 'emp-1', role: 'EMPLOYEE', organizationId: 'org-alpha' });
    const empBackend = createBatch3MockBackend({
      user: emp,
      users: [],
      approvals: [makeApproval()],
      sessions: [],
    });

    const empView = await renderAuthenticatedRoute('/approvals');
    expect(
      await screen.findByRole('heading', { name: /my workspace/i }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(empBackend.calls.some((c) => c.url.includes('/approvals'))).toBe(false);
    empView.unmount();
    empBackend.spy.mockRestore();

    // Org Beta isolation: does not display Org Alpha approval items
    const adminBeta = makeAuthUser({
      id: 'admin-beta',
      role: 'ADMIN',
      organizationId: 'org-beta',
      organization: { id: 'org-beta', name: 'Org Beta', slug: 'beta', timezone: 'UTC', logoUrl: null },
    });
    createBatch3MockBackend({
      user: adminBeta,
      users: [],
      approvals: [
        makeApproval({
          id: 'appr-beta',
          organizationId: 'org-beta',
          task: {
            id: 'task-beta',
            title: 'Beta Turbine Inspection',
            status: 'IN_REVIEW',
            assigneeId: 'emp-b',
            version: 1,
          },
        }),
      ],
      sessions: [],
    });

    await renderAuthenticatedRoute('/approvals');
    expect(
      await screen.findByText('Beta Turbine Inspection', {}, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(screen.queryByText('Valve Pressure Certification')).not.toBeInTheDocument();
  });

  it('supports Employee Attendance check-in/out lifecycle, duplicate action guards, date range validation, and URL userId tampering defense', async () => {
    const user = userEvent.setup();
    const emp = makeAuthUser({
      id: 'emp-1',
      role: 'EMPLOYEE',
      firstName: 'Grace',
      lastName: 'Hopper',
      organizationId: 'org-alpha',
    });

    const world: Batch3World = {
      user: emp,
      users: [],
      approvals: [],
      sessions: [
        {
          id: 'other-emp-session',
          organizationId: 'org-alpha',
          userId: 'other-user-99',
          checkInAt: '2026-12-17T08:00:00.000Z',
          checkOutAt: '2026-12-17T16:00:00.000Z',
          durationMinutes: 480,
          timezone: 'UTC',
          notes: 'CONFIDENTIAL_OTHER_USER_NOTE',
        },
      ],
      failAttendanceToday: true,
    };
    const backend = createBatch3MockBackend(world);

    await renderAuthenticatedRoute('/attendance?userId=other-user-99');

    // Error & Retry on /attendance/today
    const errAlert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(within(errAlert).getByText(/attendance telemetry unavailable/i)).toBeInTheDocument();
    world.failAttendanceToday = false;
    await user.click(within(errAlert).getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Off Shift')).toBeInTheDocument();
    // Employee must NOT see member filter, must NOT query /users or ?userId=, and must NOT see other user's note
    expect(screen.queryByLabelText(/filter by member/i)).not.toBeInTheDocument();
    expect(screen.queryByText('CONFIDENTIAL_OTHER_USER_NOTE')).not.toBeInTheDocument();
    expect(backend.calls.some((c) => c.url.includes('/users'))).toBe(false);
    expect(backend.calls.some((c) => c.url.includes('userId=other-user-99'))).toBe(false);

    // Check Out is disabled while checked out; Check In is enabled
    const checkInBtn = screen.getByRole('button', { name: /^check in$/i });
    const checkOutBtn = screen.getByRole('button', { name: /^check out$/i });
    expect(checkInBtn).toBeEnabled();
    expect(checkOutBtn).toBeDisabled();

    // Perform Check In
    await user.type(screen.getByLabelText(/shift notes/i), 'Morning turbine inspection');
    await user.click(checkInBtn);

    expect(await screen.findByText('Active Shift')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^check in$/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /^check out$/i })).toBeEnabled();

    // Perform Check Out
    await user.click(screen.getByRole('button', { name: /^check out$/i }));
    expect(await screen.findByText('Off Shift')).toBeInTheDocument();
    expect(screen.getAllByText('4h 15m').length).toBeGreaterThan(0);

    // Date validation: valid startDate queries backend, then invalid endDate < startDate blocks invalid query
    await user.type(screen.getByLabelText(/from date/i), '2026-12-20');
    await waitFor(() => {
      expect(
        backend.calls.some(
          (c) => c.url.includes('/attendance/history') && c.url.includes('startDate=2026-12-20')
        )
      ).toBe(true);
    });
    const historyCountBeforeInvalid = backend.calls.filter((c) =>
      c.url.includes('/attendance/history')
    ).length;
    await user.type(screen.getByLabelText(/to date/i), '2026-12-10');
    expect(
      await screen.findByText(/end date cannot be earlier than start date/i)
    ).toBeInTheDocument();
    const historyCountAfterInvalid = backend.calls.filter((c) =>
      c.url.includes('/attendance/history')
    ).length;
    expect(historyCountAfterInvalid).toBe(historyCountBeforeInvalid);

    // Fix endDate >= startDate triggers valid history query
    await user.clear(screen.getByLabelText(/to date/i));
    await user.type(screen.getByLabelText(/to date/i), '2026-12-22');
    await waitFor(() => {
      expect(
        backend.calls.some(
          (c) =>
            c.url.includes('/attendance/history') &&
            c.url.includes('startDate=2026-12-20') &&
            c.url.includes('endDate=2026-12-22')
        )
      ).toBe(true);
    });
  });

  it('supports MANAGER/ADMIN authorized user-filtered attendance history and isolates organization cache', async () => {
    const user = userEvent.setup();
    const manager = makeAuthUser({ id: 'mgr-1', role: 'MANAGER', organizationId: 'org-alpha' });
    const emp2: OrganizationUserSummary = {
      ...makeAuthUser({
        id: 'emp-2',
        role: 'EMPLOYEE',
        firstName: 'Ada',
        lastName: 'Lovelace',
        email: 'ada@alpha.test',
        organizationId: 'org-alpha',
      }),
      department: null,
    };

    const backend = createBatch3MockBackend({
      user: manager,
      users: [emp2],
      approvals: [],
      sessions: [
        {
          id: 'sess-alpha-emp2',
          organizationId: 'org-alpha',
          userId: 'emp-2',
          checkInAt: '2026-12-18T08:00:00.000Z',
          checkOutAt: '2026-12-18T10:00:00.000Z',
          durationMinutes: 120,
          timezone: 'UTC',
          notes: 'Alpha Telemetry Shift',
          user: {
            id: emp2.id,
            firstName: emp2.firstName,
            lastName: emp2.lastName,
            email: emp2.email,
            role: emp2.role,
          },
        },
      ],
    });

    const mgrView = await renderAuthenticatedRoute('/attendance');
    expect((await screen.findAllByText('Alpha Telemetry Shift')).length).toBeGreaterThan(0);

    await user.selectOptions(screen.getByLabelText(/filter by member/i), emp2.id);
    await waitFor(() => {
      expect(
        backend.calls.some(
          (c) => c.url.includes('/attendance/history') && c.url.includes(`userId=${emp2.id}`)
        )
      ).toBe(true);
    });

    mgrView.unmount();
    backend.spy.mockRestore();

    // Org Beta isolation: does not see Org Alpha sessions
    const mgrBeta = makeAuthUser({
      id: 'mgr-beta',
      role: 'MANAGER',
      organizationId: 'org-beta',
      organization: { id: 'org-beta', name: 'Org Beta', slug: 'beta', timezone: 'UTC', logoUrl: null },
    });
    createBatch3MockBackend({
      user: mgrBeta,
      users: [],
      approvals: [],
      sessions: [
        {
          id: 'sess-beta',
          organizationId: 'org-beta',
          userId: 'emp-beta',
          checkInAt: '2026-12-18T09:00:00.000Z',
          checkOutAt: '2026-12-18T11:00:00.000Z',
          durationMinutes: 120,
          timezone: 'UTC',
          notes: 'Beta Subgrid Shift',
          user: {
            id: 'emp-beta',
            firstName: 'Alan',
            lastName: 'Turing',
            email: 'alan@beta.test',
            role: 'EMPLOYEE',
          },
        },
      ],
    });

    await renderAuthenticatedRoute('/attendance');
    expect((await screen.findAllByText('Beta Subgrid Shift')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Alpha Telemetry Shift')).not.toBeInTheDocument();
  });
});
