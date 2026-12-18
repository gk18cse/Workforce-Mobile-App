import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../app/providers';
import { AppRoutes } from '../../app/router';
import { createAppQueryClient } from '../../lib/queryClient';
import { MemoryStorageAdapter, sessionTokenStore } from '../../lib/secureStorage';
import type { AuthUser } from '../../types/auth';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function makeUser(overrides: Partial<AuthUser> = {}): AuthUser {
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

function mockBackendForUser(
  user: AuthUser,
  options: {
    empty?: boolean;
    failAnalytics?: boolean;
    seenUrls?: string[];
  } = {}
) {
  return vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);
    options.seenUrls?.push(url);

    if (url.endsWith('/auth/me')) {
      return jsonResponse(200, { status: 'success', data: { user } });
    }

    if (url.endsWith('/auth/logout')) {
      return jsonResponse(200, {
        status: 'success',
        data: { message: 'Logged out successfully' },
      });
    }

    if (url.endsWith('/analytics/dashboard')) {
      if (options.failAnalytics) {
        return jsonResponse(500, {
          status: 'error',
          statusCode: 500,
          message: 'Analytics service unavailable',
        });
      }
      if (options.empty) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            role: user.role,
            totalTasks: 0,
            overdueTasks: 0,
            tasksByStatus: {},
            tasksByPriority: {},
            openIssuesCount: 0,
            pendingApprovalsCount: 0,
            unreadNotifications: 0,
            totalProjectsCount: 0,
            myAttendanceToday: { minutesLogged: 0, isCheckedIn: false },
            ...(user.role !== 'EMPLOYEE'
              ? { activeUsersCount: 0, totalDepartmentsCount: 0, activeCheckInsCount: 0 }
              : {}),
          },
        });
      }
      return jsonResponse(200, {
        status: 'success',
        data: {
          role: user.role,
          totalTasks: user.role === 'EMPLOYEE' ? 4 : 18,
          overdueTasks: user.role === 'EMPLOYEE' ? 1 : 2,
          tasksByStatus:
            user.role === 'EMPLOYEE'
              ? { COMPLETED: 2, IN_PROGRESS: 1, IN_REVIEW: 1 }
              : { COMPLETED: 7, IN_PROGRESS: 6, IN_REVIEW: 3, BLOCKED: 2 },
          tasksByPriority: { HIGH: 4, MEDIUM: 10 },
          openIssuesCount: user.role === 'EMPLOYEE' ? 1 : 3,
          pendingApprovalsCount: user.role === 'EMPLOYEE' ? 1 : 5,
          unreadNotifications: 2,
          totalProjectsCount: 4,
          myAttendanceToday: { minutesLogged: 215, isCheckedIn: true },
          ...(user.role !== 'EMPLOYEE'
            ? { activeUsersCount: 24, totalDepartmentsCount: 4, activeCheckInsCount: 11 }
            : {}),
        },
      });
    }

    if (url.endsWith('/analytics/reports')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          range: { startDate: '2026-11-17T00:00:00.000Z', endDate: '2026-12-17T00:00:00.000Z' },
          tasksByStatus: [],
          tasksByPriority: [],
          issuesByStatus: [],
          approvalsByStatus: [],
          projectsByStatus: [],
          attendanceSummary: {
            completedSessions: options.empty ? 0 : 42,
            totalMinutes: options.empty ? 0 : 12600,
            totalHours: options.empty ? 0 : 210,
          },
        },
      });
    }

    if (url.includes('/departments')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'dept-1',
                  organizationId: user.organizationId,
                  name: 'Field Engineering',
                  code: 'ENG',
                  managerId: null,
                  createdAt: '2026-12-01T00:00:00.000Z',
                  updatedAt: '2026-12-01T00:00:00.000Z',
                  manager: null,
                  _count: { users: 14, projects: 3 },
                },
              ],
          pagination: { page: 1, limit: 8, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/projects')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'proj-1',
                  organizationId: user.organizationId,
                  departmentId: 'dept-1',
                  managerId: null,
                  name: 'Substation Telemetry Rollout',
                  description: null,
                  status: 'ON_TRACK',
                  startDate: null,
                  deadline: '2026-12-25T00:00:00.000Z',
                  createdAt: '2026-12-01T00:00:00.000Z',
                  updatedAt: '2026-12-01T00:00:00.000Z',
                  department: { id: 'dept-1', name: 'Field Engineering', code: 'ENG' },
                  manager: null,
                  _count: { tasks: 9 },
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/tasks')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'task-1',
                  organizationId: user.organizationId,
                  projectId: 'proj-1',
                  workflowId: 'wf-1',
                  currentStageId: 'stage-1',
                  assigneeId: user.id,
                  creatorId: user.id,
                  title: 'Inspect Transformer Relay',
                  description: null,
                  priority: 'HIGH',
                  status: url.includes('IN_REVIEW') ? 'IN_REVIEW' : 'IN_PROGRESS',
                  dueDate: '2026-12-20T00:00:00.000Z',
                  estimatedHours: 4,
                  actualHours: null,
                  tags: null,
                  version: 1,
                  createdAt: '2026-12-10T00:00:00.000Z',
                  updatedAt: '2026-12-10T00:00:00.000Z',
                  project: { id: 'proj-1', name: 'Substation Telemetry Rollout', status: 'ON_TRACK' },
                  currentStage: {
                    id: 'stage-1',
                    name: 'Field Review',
                    orderIndex: 2,
                    color: null,
                    isInitial: false,
                    isFinal: false,
                    requiresApproval: true,
                  },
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
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/approvals')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'appr-1',
                  organizationId: user.organizationId,
                  taskId: 'task-1',
                  stageId: 'stage-1',
                  requesterId: 'emp-9',
                  approverId: null,
                  status: 'PENDING',
                  comments: null,
                  requestedAt: '2026-12-17T08:00:00.000Z',
                  actionedAt: null,
                  createdAt: '2026-12-17T08:00:00.000Z',
                  updatedAt: '2026-12-17T08:00:00.000Z',
                  task: {
                    id: 'task-1',
                    title: 'Valve Pressure Certification',
                    status: 'IN_REVIEW',
                    assigneeId: 'emp-9',
                    version: 2,
                  },
                  stage: { id: 'stage-1', name: 'Safety Sign-Off', isFinal: true, requiresApproval: true },
                  requester: {
                    id: 'emp-9',
                    firstName: 'Grace',
                    lastName: 'Hopper',
                    email: 'grace@northstar.test',
                    role: 'EMPLOYEE',
                  },
                  approver: null,
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/issues')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'issue-1',
                  organizationId: user.organizationId,
                  taskId: 'task-1',
                  reporterId: 'emp-9',
                  resolverId: null,
                  title: 'Lockout Key Missing at Bay 4',
                  description: 'Needs facility supervisor sign-off.',
                  priority: 'HIGH',
                  status: 'OPEN',
                  resolutionDetails: null,
                  reportedAt: '2026-12-17T07:00:00.000Z',
                  resolvedAt: null,
                  createdAt: '2026-12-17T07:00:00.000Z',
                  updatedAt: '2026-12-17T07:00:00.000Z',
                  task: {
                    id: 'task-1',
                    title: 'Inspect Transformer Relay',
                    status: 'BLOCKED',
                    assigneeId: user.id,
                    creatorId: user.id,
                  },
                  reporter: {
                    id: 'emp-9',
                    firstName: 'Grace',
                    lastName: 'Hopper',
                    email: 'grace@northstar.test',
                    role: 'EMPLOYEE',
                  },
                  resolver: null,
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/users')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  ...user,
                  role: 'EMPLOYEE',
                  firstName: 'Grace',
                  lastName: 'Hopper',
                  email: 'grace@northstar.test',
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.endsWith('/attendance/today')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          localDate: '2026-12-17',
          timezone: 'UTC',
          isCheckedIn: !options.empty,
          activeSession: options.empty
            ? null
            : {
                id: 'att-1',
                organizationId: user.organizationId,
                userId: user.id,
                checkInAt: '2026-12-17T08:00:00.000Z',
                checkOutAt: null,
                durationMinutes: null,
                timezone: 'UTC',
                notes: null,
              },
          sessions: options.empty
            ? []
            : [
                {
                  id: 'att-1',
                  organizationId: user.organizationId,
                  userId: user.id,
                  checkInAt: '2026-12-17T08:00:00.000Z',
                  checkOutAt: null,
                  durationMinutes: null,
                  timezone: 'UTC',
                  notes: null,
                },
              ],
          totalMinutesToday: options.empty ? 0 : 215,
        },
      });
    }

    if (url.includes('/audit')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'audit-1',
                  organizationId: user.organizationId,
                  actorId: user.id,
                  actor: {
                    id: user.id,
                    firstName: user.firstName,
                    lastName: user.lastName,
                    email: user.email,
                    role: user.role,
                  },
                  entityType: 'Task',
                  entityId: 'task-1',
                  task: { id: 'task-1', title: 'Inspect Transformer Relay' },
                  action: 'TASK_UPDATED',
                  previousState: null,
                  newState: null,
                  createdAt: '2026-12-17T09:00:00.000Z',
                },
              ],
          pagination: { page: 1, limit: 6, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    if (url.includes('/calendar/events')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          range: { startDate: '2026-12-17', endDate: '2026-12-31' },
          events: options.empty
            ? []
            : [
                {
                  id: 'evt-1',
                  entityType: 'Project',
                  entityId: 'proj-1',
                  title: 'Substation Telemetry Rollout',
                  date: '2026-12-25T00:00:00.000Z',
                  status: 'ON_TRACK',
                },
              ],
        },
      });
    }

    if (url.includes('/notifications/read-all')) {
      return jsonResponse(200, {
        status: 'success',
        data: { message: 'All notifications marked as read', count: 2 },
      });
    }

    if (url.includes('/notifications')) {
      return jsonResponse(200, {
        status: 'success',
        data: {
          items: options.empty
            ? []
            : [
                {
                  id: 'notif-1',
                  organizationId: user.organizationId,
                  userId: user.id,
                  type: 'APPROVAL_REQUESTED',
                  title: 'Approval Needed',
                  message: 'Valve Pressure Certification awaits review.',
                  entityType: 'Approval',
                  entityId: 'appr-1',
                  isRead: false,
                  readAt: null,
                  createdAt: '2026-12-17T08:00:00.000Z',
                },
              ],
          unreadCount: options.empty ? 0 : 2,
          pagination: { page: 1, limit: 8, total: options.empty ? 0 : 1, totalPages: 1 },
        },
      });
    }

    throw new Error(`Unexpected fetch URL: ${url}`);
  });
}

async function seedTokensAndRender(initialPath: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'valid-access-token',
    refreshToken: 'valid-refresh-token',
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

describe('Phase 7 — Role-Based Application Shell & Dashboards', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('renders AdminDashboard with live organization KPIs, departments, approvals, and full admin navigation', async () => {
    mockBackendForUser(makeUser({ role: 'ADMIN' }));

    await seedTokensAndRender('/dashboard');

    expect(
      await screen.findByRole('heading', { name: /organization overview/i }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(await screen.findByText('24')).toBeInTheDocument();
    expect(await screen.findByText('210h')).toBeInTheDocument();
    expect((await screen.findAllByText('Field Engineering')).length).toBeGreaterThan(0);
    expect(await screen.findByText('Valve Pressure Certification')).toBeInTheDocument();
    expect(await screen.findByText('Lockout Key Missing at Bay 4')).toBeInTheDocument();

    const sidebar = screen.getByRole('complementary', { name: /primary sidebar navigation/i });
    expect(within(sidebar).getByRole('link', { name: /users & invites/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /departments/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /analytics & reports/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /approvals/i })).toBeInTheDocument();
  });

  it('renders ManagerDashboard with team operations, pending approvals, roster, and hides ADMIN-only Departments link', async () => {
    mockBackendForUser(makeUser({ role: 'MANAGER', firstName: 'Linus', lastName: 'Torvalds' }));

    await seedTokensAndRender('/dashboard');

    expect(await screen.findByRole('heading', { name: /team operations overview/i })).toBeInTheDocument();
    expect(screen.getByText('Valve Pressure Certification')).toBeInTheDocument();
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('Inspect Transformer Relay')).toBeInTheDocument();

    const sidebar = screen.getByRole('complementary', { name: /primary sidebar navigation/i });
    expect(within(sidebar).getByRole('link', { name: /approvals/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /users & invites/i })).toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: /^departments$/i })).not.toBeInTheDocument();
  });

  it('renders EmployeeDashboard using employee-scoped APIs only and restricts admin/manager navigation links', async () => {
    const seenUrls: string[] = [];
    mockBackendForUser(
      makeUser({ role: 'EMPLOYEE', firstName: 'Grace', lastName: 'Hopper' }),
      { seenUrls }
    );

    await seedTokensAndRender('/dashboard');

    expect(
      await screen.findByRole('heading', { name: /my workspace/i }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect((await screen.findAllByText('Inspect Transformer Relay')).length).toBeGreaterThan(0);
    expect(await screen.findByText(/checked in/i)).toBeInTheDocument();

    // Ensure EmployeeDashboard does not call admin/manager endpoints
    expect(seenUrls.some((u) => u.includes('/users'))).toBe(false);
    expect(seenUrls.some((u) => u.includes('/approvals'))).toBe(false);
    expect(seenUrls.some((u) => u.includes('/analytics/reports'))).toBe(false);

    const sidebar = screen.getByRole('complementary', { name: /primary sidebar navigation/i });
    expect(within(sidebar).getByRole('link', { name: /my tasks/i })).toBeInTheDocument();
    expect(within(sidebar).getByRole('link', { name: /attendance/i })).toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: /users & invites/i })).not.toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: /^departments$/i })).not.toBeInTheDocument();
    expect(within(sidebar).queryByRole('link', { name: /approvals/i })).not.toBeInTheDocument();
  });

  it('redirects unauthorized roles away from restricted routes back to /dashboard', async () => {
    mockBackendForUser(makeUser({ role: 'EMPLOYEE', firstName: 'Grace', lastName: 'Hopper' }));

    await seedTokensAndRender('/approvals');

    expect(await screen.findByRole('heading', { name: /my workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /approvals queue/i })).not.toBeInTheDocument();
  });

  it('handles dashboard API error with Retry and empty API payloads cleanly', async () => {
    const user = userEvent.setup();
    const admin = makeUser({ role: 'ADMIN' });
    const spy = mockBackendForUser(admin, { failAnalytics: true });

    await seedTokensAndRender('/dashboard');

    const alert = await screen.findByRole('alert', {}, { timeout: 5000 });
    expect(within(alert).getByText(/analytics service unavailable/i)).toBeInTheDocument();

    spy.mockRestore();
    mockBackendForUser(admin, { empty: true });

    await user.click(within(alert).getByRole('button', { name: /retry/i }));

    expect(
      await screen.findByRole('heading', { name: /organization overview/i }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(await screen.findByText(/no departments created yet/i)).toBeInTheDocument();
    expect(await screen.findByText(/no pending approvals in queue/i)).toBeInTheDocument();
  });

  it('supports mobile navigation drawer, live notifications popover, org isolation across accounts, and secure logout', async () => {
    const user = userEvent.setup();
    const orgAUser = makeUser({
      id: 'user-a',
      organizationId: 'org-a',
      role: 'ADMIN',
      organization: {
        id: 'org-a',
        name: 'Alpha Grid Org',
        slug: 'alpha-grid',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    const fetchSpy = mockBackendForUser(orgAUser);

    const view = await seedTokensAndRender('/dashboard');

    expect(await screen.findByRole('heading', { name: /organization overview/i })).toBeInTheDocument();
    expect(screen.getAllByText('Alpha Grid Org').length).toBeGreaterThan(0);

    // Mobile drawer opens and closes
    await user.click(screen.getByRole('button', { name: /open navigation/i }));
    const drawer = await screen.findByRole('dialog', { name: /mobile navigation menu/i });
    expect(within(drawer).getByRole('link', { name: /notifications/i })).toBeInTheDocument();
    await user.click(within(drawer).getByRole('button', { name: /close navigation drawer/i }));
    expect(screen.queryByRole('dialog', { name: /mobile navigation menu/i })).not.toBeInTheDocument();

    // Live notifications popover + mark all read
    await user.click(screen.getByRole('button', { name: /notifications \(2 unread\)/i }));
    const region = await screen.findByRole('region', { name: /recent notifications/i });
    expect(within(region).getByText('Approval Needed')).toBeInTheDocument();
    await user.click(within(region).getByRole('button', { name: /mark all read/i }));
    await waitFor(() => {
      expect(fetchSpy.mock.calls.some(([u]) => String(u).includes('/notifications/read-all'))).toBe(
        true
      );
    });

    // Logout clears tokens and redirects to /login
    await user.click(screen.getByRole('button', { name: /account menu/i }));
    const menu = screen.getByRole('menu', { name: /account actions/i });
    await user.click(within(menu).getByRole('menuitem', { name: /sign out/i }));

    expect(
      await screen.findByRole('heading', { name: /welcome back/i }, { timeout: 5000 })
    ).toBeInTheDocument();
    expect(sessionTokenStore.getAccessToken()).toBeNull();
    await expect(sessionTokenStore.getRefreshToken()).resolves.toBeNull();
    view.unmount();

    // Organization B session must not leak Organization A data
    fetchSpy.mockRestore();
    const orgBUser = makeUser({
      id: 'user-b',
      organizationId: 'org-b',
      role: 'ADMIN',
      organization: {
        id: 'org-b',
        name: 'Beta Robotics',
        slug: 'beta-robotics',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    mockBackendForUser(orgBUser);

    await seedTokensAndRender('/dashboard');
    expect(await screen.findByRole('heading', { name: /organization overview/i })).toBeInTheDocument();
    expect(screen.getAllByText('Beta Robotics').length).toBeGreaterThan(0);
    expect(screen.queryByText('Alpha Grid Org')).not.toBeInTheDocument();
  });
});
