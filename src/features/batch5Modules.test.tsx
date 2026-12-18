import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../app/providers';
import { AppRoutes } from '../app/router';
import { createAppQueryClient } from '../lib/queryClient';
import { MemoryStorageAdapter, sessionTokenStore } from '../lib/secureStorage';
import type { AuthUser } from '../types/auth';
import type {
  AnalyticsReportsData,
  DashboardAnalytics,
  DepartmentSummaryItem,
  OrganizationSettings,
  SettingsProfile,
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

interface Batch5World {
  user: AuthUser;
  dashboard: DashboardAnalytics;
  reports: AnalyticsReportsData;
  departments: DepartmentSummaryItem[];
  profile: SettingsProfile;
  orgSettings: OrganizationSettings;
  failReports?: boolean;
  failProfile?: boolean;
  delayProfileUpdateMs?: number;
}

function createBatch5MockBackend(world: Batch5World) {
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
      if (url.endsWith('/auth/logout') && method === 'POST') {
        return jsonResponse(200, { status: 'success', data: { message: 'Signed out' } });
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
      if (url.includes('/departments') && method === 'GET') {
        const scoped = world.departments.filter(
          (d) => d.organizationId === world.user.organizationId
        );
        return jsonResponse(200, {
          status: 'success',
          data: {
            items: scoped,
            pagination: { page: 1, limit: 100, total: scoped.length, totalPages: 1 },
          },
        });
      }
      if (url.includes('/analytics/dashboard') && method === 'GET') {
        return jsonResponse(200, { status: 'success', data: world.dashboard });
      }
      if (url.includes('/analytics/reports') && method === 'GET') {
        if (world.failReports) {
          return jsonResponse(500, { status: 'error', message: 'Analytics query failed' });
        }
        if (world.user.role === 'EMPLOYEE') {
          return jsonResponse(403, { status: 'error', message: 'Insufficient role permissions' });
        }
        return jsonResponse(200, { status: 'success', data: world.reports });
      }
      if (url.endsWith('/settings/profile') && method === 'GET') {
        if (world.failProfile) {
          return jsonResponse(500, { status: 'error', message: 'Profile store error' });
        }
        return jsonResponse(200, { status: 'success', data: { profile: world.profile } });
      }
      if (url.endsWith('/settings/profile') && method === 'PUT') {
        if (world.delayProfileUpdateMs) {
          await new Promise((resolve) => setTimeout(resolve, world.delayProfileUpdateMs));
        }
        const b = body ?? {};
        const prefs = (b.preferences as Record<string, unknown> | undefined) ?? {};
        const now = new Date(Date.now() + 1000).toISOString();
        world.profile = {
          ...world.profile,
          firstName: typeof b.firstName === 'string' ? b.firstName : world.profile.firstName,
          lastName: typeof b.lastName === 'string' ? b.lastName : world.profile.lastName,
          timezone: typeof b.timezone === 'string' ? b.timezone : world.profile.timezone,
          avatarUrl:
            b.avatarUrl !== undefined ? (b.avatarUrl as string | null) : world.profile.avatarUrl,
          updatedAt: now,
          preference: {
            userId: world.profile.id,
            emailNotifications:
              typeof prefs.emailNotifications === 'boolean'
                ? prefs.emailNotifications
                : (world.profile.preference?.emailNotifications ?? true),
            pushNotifications:
              typeof prefs.pushNotifications === 'boolean'
                ? prefs.pushNotifications
                : (world.profile.preference?.pushNotifications ?? true),
            theme:
              prefs.theme === 'light' || prefs.theme === 'dark' || prefs.theme === 'system'
                ? prefs.theme
                : (world.profile.preference?.theme ?? 'system'),
            updatedAt: now,
          },
        };
        world.user = {
          ...world.user,
          firstName: world.profile.firstName,
          lastName: world.profile.lastName,
          timezone: world.profile.timezone,
          avatarUrl: world.profile.avatarUrl,
        };
        return jsonResponse(200, { status: 'success', data: { profile: world.profile } });
      }
      if (url.endsWith('/settings/org') && method === 'GET') {
        return jsonResponse(200, { status: 'success', data: { organization: world.orgSettings } });
      }
      if (url.endsWith('/settings/org') && method === 'PUT') {
        if (world.user.role !== 'ADMIN') {
          return jsonResponse(403, { status: 'error', message: 'Admin role required' });
        }
        const b = body ?? {};
        world.orgSettings = {
          ...world.orgSettings,
          name: typeof b.name === 'string' ? b.name : world.orgSettings.name,
          timezone: typeof b.timezone === 'string' ? b.timezone : world.orgSettings.timezone,
          logoUrl:
            b.logoUrl !== undefined ? (b.logoUrl as string | null) : world.orgSettings.logoUrl,
          updatedAt: new Date(Date.now() + 1000).toISOString(),
        };
        world.user = {
          ...world.user,
          organization: {
            id: world.user.organization?.id ?? world.orgSettings.id,
            slug: world.user.organization?.slug ?? world.orgSettings.slug,
            name: world.orgSettings.name,
            timezone: world.orgSettings.timezone,
            logoUrl: world.orgSettings.logoUrl,
          },
        };
        return jsonResponse(200, { status: 'success', data: { organization: world.orgSettings } });
      }
      if (url.endsWith('/settings/password') && method === 'PUT') {
        return jsonResponse(200, {
          status: 'success',
          data: { message: 'Password updated successfully. Please sign in again.' },
        });
      }

      return jsonResponse(200, { status: 'success', data: {} });
    });

  return { spy, calls };
}

function makeBaseWorld(overrides: Partial<Batch5World> = {}): Batch5World {
  const user = overrides.user ?? makeAuthUser();
  return {
    user,
    dashboard: {
      role: user.role,
      totalTasks: 12,
      overdueTasks: 2,
      tasksByStatus: { COMPLETED: 5, IN_PROGRESS: 4, TODO: 3 },
      tasksByPriority: { HIGH: 6, MEDIUM: 6 },
      openIssuesCount: 2,
      pendingApprovalsCount: 1,
      unreadNotifications: 0,
      totalProjectsCount: 3,
      myAttendanceToday: { minutesLogged: 240, isCheckedIn: true },
      activeUsersCount: 14,
      totalDepartmentsCount: 3,
      activeCheckInsCount: 6,
    },
    reports: {
      range: {
        startDate: '2026-11-18T00:00:00.000Z',
        endDate: '2026-12-18T23:59:59.999Z',
      },
      tasksByStatus: [
        { status: 'COMPLETED', count: 6 },
        { status: 'IN_PROGRESS', count: 4 },
      ],
      tasksByPriority: [
        { priority: 'HIGH', count: 7 },
        { priority: 'LOW', count: 3 },
      ],
      issuesByStatus: [
        { status: 'OPEN', count: 1 },
        { status: 'RESOLVED', count: 3 },
      ],
      approvalsByStatus: [
        { status: 'APPROVED', count: 5 },
        { status: 'PENDING', count: 2 },
      ],
      projectsByStatus: [
        { status: 'ON_TRACK', count: 2 },
        { status: 'AT_RISK', count: 1 },
      ],
      attendanceSummary: {
        completedSessions: 18,
        totalMinutes: 4320,
        totalHours: 72,
      },
    },
    departments: [
      {
        id: '33333333-3333-3333-3333-333333333333',
        organizationId: user.organizationId,
        name: 'Field Engineering',
        code: 'ENG',
        managerId: user.id,
        createdAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-01T00:00:00.000Z',
        manager: null,
        _count: { users: 8, projects: 2 },
      },
    ],
    profile: {
      id: user.id,
      organizationId: user.organizationId,
      departmentId: user.departmentId,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      avatarUrl: null,
      role: user.role,
      timezone: user.timezone,
      isActive: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      preference: {
        userId: user.id,
        emailNotifications: true,
        pushNotifications: true,
        theme: 'system',
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
    },
    orgSettings: {
      id: user.organization?.id ?? user.organizationId,
      name: user.organization?.name ?? 'Northstar Field Ops',
      slug: user.organization?.slug ?? 'northstar-ops',
      timezone: user.organization?.timezone ?? user.timezone,
      logoUrl: user.organization?.logoUrl ?? null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
    ...overrides,
  };
}

async function renderApp(initialEntry: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'access-token-batch5',
    refreshToken: 'refresh-token-batch5',
  });
  const queryClient = createAppQueryClient();
  const rendered = render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>
  );
  return { ...rendered, queryClient };
}

describe('Phase 8 Batch 5 — Analytics, Reports & Settings', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('supports Analytics & Reports error retry, live charts, date validation, department filter, empty state, and org isolation', async () => {
    const user = userEvent.setup();
    const world = makeBaseWorld({
      user: makeAuthUser({ role: 'MANAGER' }),
      failReports: true,
    });

    const { calls } = createBatch5MockBackend(world);
    const { queryClient, unmount } = await renderApp('/analytics');

    expect(
      await screen.findByText('Analytics query failed', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    world.failReports = false;
    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect(await screen.findByText('Task Completion & Status')).toBeInTheDocument();
    expect(screen.getAllByText('72h').length).toBeGreaterThan(0);
    expect(screen.getByText(/Completion rate: 60%/i)).toBeInTheDocument();

    // Department filter passes departmentId query param
    await user.selectOptions(
      screen.getByLabelText(/department/i),
      '33333333-3333-3333-3333-333333333333'
    );
    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.url.includes('/analytics/reports') &&
            c.url.includes('departmentId=33333333-3333-3333-3333-333333333333')
        )
      ).toBe(true);
    });

    // Invalid date range blocks requests cleanly
    const countBeforeInvalid = calls.filter((c) => c.url.includes('/analytics/reports')).length;
    fireEvent.change(screen.getByLabelText(/start date/i), { target: { value: '2026-12-20' } });
    fireEvent.change(screen.getByLabelText(/end date/i), { target: { value: '2026-12-10' } });
    expect(await screen.findByText('End date cannot be earlier than start date')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/analytics/reports')).length).toBe(
      countBeforeInvalid
    );

    // Organization isolation + empty report handling without fabricated metrics
    queryClient.clear();
    unmount();
    const orgBUser = makeAuthUser({
      id: '99999999-9999-9999-9999-999999999992',
      organizationId: '88888888-8888-8888-8888-888888888882',
      role: 'ADMIN',
      organization: {
        id: '88888888-8888-8888-8888-888888888882',
        name: 'Bravo Energy',
        slug: 'bravo',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    world.user = orgBUser;
    world.reports = {
      range: { startDate: '2026-11-18T00:00:00.000Z', endDate: '2026-12-18T23:59:59.999Z' },
      tasksByStatus: [],
      tasksByPriority: [],
      issuesByStatus: [],
      approvalsByStatus: [],
      projectsByStatus: [],
      attendanceSummary: { completedSessions: 0, totalMinutes: 0, totalHours: 0 },
    };

    await renderApp('/analytics');
    expect(await screen.findByText('No analytics activity in range')).toBeInTheDocument();
  });

  it('redirects EMPLOYEE away from /analytics and never queries /analytics/reports', async () => {
    const world = makeBaseWorld({
      user: makeAuthUser({ role: 'EMPLOYEE' }),
    });
    const { calls } = createBatch5MockBackend(world);

    await renderApp('/analytics');

    expect(await screen.findByText('My Workspace Dashboard')).toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/analytics/reports'))).toBe(false);
  });

  it('supports Settings profile & preferences validation, duplicate-submit guard, ADMIN org updates, and password rotation sign-out', async () => {
    const user = userEvent.setup();
    const world = makeBaseWorld({
      user: makeAuthUser({ role: 'ADMIN' }),
      failProfile: true,
      delayProfileUpdateMs: 80,
    });

    const { calls } = createBatch5MockBackend(world);
    await renderApp('/settings');

    expect(
      await screen.findByText('Profile store error', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    world.failProfile = false;
    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect(await screen.findByLabelText(/first name/i)).toHaveValue('Linus');

    // Unsafe URL rejected by Zod
    await user.type(screen.getByLabelText(/avatar url/i), 'javascript:alert(1)');
    await user.click(screen.getByRole('button', { name: /save profile & preferences/i }));
    expect(await screen.findByText('URL must be a valid HTTP or HTTPS address')).toBeInTheDocument();

    // Valid update + duplicate double-click submit guard
    const avatarInput = screen.getByLabelText(/avatar url/i);
    await user.clear(avatarInput);
    await user.type(avatarInput, 'https://cdn.northstar.test/avatar.png');
    await user.selectOptions(screen.getByLabelText(/theme preference/i), 'dark');

    const saveProfileBtn = screen.getByRole('button', { name: /save profile & preferences/i });
    await Promise.all([user.click(saveProfileBtn), user.click(saveProfileBtn)]);

    await waitFor(() => {
      const profilePuts = calls.filter(
        (c) => c.method === 'PUT' && c.url.endsWith('/settings/profile')
      );
      expect(profilePuts).toHaveLength(1);
    });

    // ADMIN can update Organization settings
    const orgNameInput = screen.getByLabelText(/organization name/i);
    await user.clear(orgNameInput);
    await user.type(orgNameInput, 'Northstar Energy Grid');
    await user.click(screen.getByRole('button', { name: /save organization settings/i }));

    await waitFor(() => {
      expect(
        calls.some(
          (c) =>
            c.method === 'PUT' &&
            c.url.endsWith('/settings/org') &&
            (c.body as Record<string, unknown>)?.name === 'Northstar Energy Grid'
        )
      ).toBe(true);
    });

    // Password change validates match, calls /settings/password, and signs out to /login
    await user.type(
      screen.getByLabelText(/current password/i, { selector: 'input' }),
      'OldPass#123'
    );
    await user.type(
      screen.getByLabelText(/^new password/i, { selector: 'input' }),
      'NewStrong#456'
    );
    await user.type(
      screen.getByLabelText(/confirm new password/i, { selector: 'input' }),
      'Mismatch#999'
    );
    await user.click(screen.getByRole('button', { name: /update password/i }));
    expect(await screen.findByText('New passwords do not match')).toBeInTheDocument();

    const confirmInput = screen.getByLabelText(/confirm new password/i, { selector: 'input' });
    await user.clear(confirmInput);
    await user.type(confirmInput, 'NewStrong#456');
    await user.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() => {
      expect(
        calls.some((c) => c.method === 'PUT' && c.url.endsWith('/settings/password'))
      ).toBe(true);
      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });
  });

  it('restricts EMPLOYEE from editing organization settings and preserves org isolation in Settings', async () => {
    const employee = makeAuthUser({
      id: '55555555-5555-5555-5555-555555555555',
      role: 'EMPLOYEE',
      firstName: 'Grace',
      lastName: 'Hopper',
      email: 'grace@northstar.test',
    });
    const world = makeBaseWorld({ user: employee });
    const { calls } = createBatch5MockBackend(world);

    const { queryClient, unmount } = await renderApp('/settings');

    expect(
      await screen.findByText(/Only Organization Admins can modify workspace name/i)
    ).toBeInTheDocument();
    expect(screen.getAllByText('Northstar Field Ops').length).toBeGreaterThan(0);
    expect(
      screen.queryByRole('button', { name: /save organization settings/i })
    ).not.toBeInTheDocument();
    expect(screen.getByText(/Phase 10 Android/i)).toBeInTheDocument();
    expect(calls.some((c) => c.method === 'PUT' && c.url.endsWith('/settings/org'))).toBe(false);

    // Organization & user isolation on account switch
    queryClient.clear();
    unmount();
    const orgBUser = makeAuthUser({
      id: '66666666-6666-6666-6666-666666666666',
      organizationId: '77777777-7777-7777-7777-777777777777',
      role: 'EMPLOYEE',
      firstName: 'Katherine',
      lastName: 'Johnson',
      email: 'katherine@bravo.test',
      organization: {
        id: '77777777-7777-7777-7777-777777777777',
        name: 'Bravo Aerospace',
        slug: 'bravo-aero',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    world.user = orgBUser;
    world.profile = {
      ...world.profile,
      id: orgBUser.id,
      organizationId: orgBUser.organizationId,
      firstName: 'Katherine',
      lastName: 'Johnson',
      email: orgBUser.email,
      role: 'EMPLOYEE',
    };
    world.orgSettings = {
      id: orgBUser.organization?.id ?? orgBUser.organizationId,
      name: 'Bravo Aerospace',
      slug: 'bravo-aero',
      timezone: 'UTC',
      logoUrl: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };

    await renderApp('/settings');
    expect(await screen.findByDisplayValue('Katherine')).toBeInTheDocument();
    expect(screen.getAllByText('Bravo Aerospace').length).toBeGreaterThan(0);
    expect(screen.queryByText('Northstar Field Ops')).not.toBeInTheDocument();
  });
});
