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
  AuditActivityItem,
  CalendarEventItem,
  NotificationItem,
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

interface Batch4World {
  user: AuthUser;
  users: OrganizationUserSummary[];
  notifications: NotificationItem[];
  calendarEvents: CalendarEventItem[];
  auditLogs: AuditActivityItem[];
  failNotificationsList?: boolean;
  failCalendar?: boolean;
  failAudit?: boolean;
  delayMarkReadMs?: number;
}

function createBatch4MockBackend(world: Batch4World) {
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

      if (url.includes('/notifications/read-all') && method === 'PATCH') {
        let updatedCount = 0;
        const now = new Date().toISOString();
        world.notifications = world.notifications.map((n) => {
          if (n.organizationId === world.user.organizationId && n.userId === world.user.id && !n.isRead) {
            updatedCount += 1;
            return { ...n, isRead: true, readAt: now };
          }
          return n;
        });
        return jsonResponse(200, {
          status: 'success',
          data: { updatedCount },
        });
      }

      if (/\/notifications\/[^/]+\/read$/.test(url) && method === 'PATCH') {
        if (world.delayMarkReadMs) {
          await new Promise((resolve) => setTimeout(resolve, world.delayMarkReadMs));
        }
        const id = decodeURIComponent(url.split('/').slice(-2)[0] ?? '');
        const existing = world.notifications.find(
          (n) => n.id === id && n.organizationId === world.user.organizationId && n.userId === world.user.id
        );
        if (!existing) {
          return jsonResponse(404, { status: 'error', message: 'Notification not found' });
        }
        const updated: NotificationItem = {
          ...existing,
          isRead: true,
          readAt: new Date().toISOString(),
        };
        world.notifications = world.notifications.map((n) => (n.id === id ? updated : n));
        return jsonResponse(200, { status: 'success', data: { notification: updated } });
      }

      if (url.includes('/notifications') && method === 'GET') {
        if (world.failNotificationsList) {
          return jsonResponse(500, { status: 'error', message: 'Notifications store unavailable' });
        }
        const query = new URLSearchParams(url.split('?')[1] ?? '');
        const page = Number(query.get('page') ?? 1);
        const limit = Number(query.get('limit') ?? 15);
        const isReadParam = query.get('isRead');

        const scoped = world.notifications.filter(
          (n) => n.organizationId === world.user.organizationId && n.userId === world.user.id
        );
        const filtered = scoped.filter((n) => {
          if (isReadParam === 'true') return n.isRead;
          if (isReadParam === 'false') return !n.isRead;
          return true;
        });
        const unreadCount = scoped.filter((n) => !n.isRead).length;
        const start = (page - 1) * limit;
        const paged = filtered.slice(start, start + limit);

        return jsonResponse(200, {
          status: 'success',
          data: {
            items: paged,
            unreadCount,
            pagination: {
              page,
              limit,
              total: filtered.length,
              totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
            },
          },
        });
      }

      if (url.includes('/calendar/events') && method === 'GET') {
        if (world.failCalendar) {
          return jsonResponse(500, { status: 'error', message: 'Calendar query failed' });
        }
        const query = new URLSearchParams(url.split('?')[1] ?? '');
        const startIso = query.get('startDate') ?? '2026-12-01T00:00:00.000Z';
        const endIso = query.get('endDate') ?? '2026-12-31T23:59:59.999Z';
        const startMs = new Date(startIso).getTime();
        const endMs = new Date(endIso).getTime();

        const filtered = world.calendarEvents.filter((ev) => {
          const ts = new Date(ev.date).getTime();
          return ts >= startMs && ts <= endMs;
        });

        return jsonResponse(200, {
          status: 'success',
          data: {
            range: { startDate: startIso, endDate: endIso },
            events: filtered,
          },
        });
      }

      if (url.includes('/audit') && method === 'GET') {
        if (world.failAudit) {
          return jsonResponse(500, { status: 'error', message: 'Audit service unavailable' });
        }
        const query = new URLSearchParams(url.split('?')[1] ?? '');
        const page = Number(query.get('page') ?? 1);
        const limit = Number(query.get('limit') ?? 20);
        const action = query.get('action');
        const entityType = query.get('entityType');
        const actorId = query.get('actorId');
        const entityId = query.get('entityId');

        const scoped = world.auditLogs.filter(
          (entry) => entry.organizationId === world.user.organizationId
        );
        const filtered = scoped.filter((entry) => {
          if (action && entry.action !== action) return false;
          if (entityType && entry.entityType !== entityType) return false;
          if (actorId && entry.actorId !== actorId) return false;
          if (entityId && entry.entityId !== entityId) return false;
          return true;
        });

        const start = (page - 1) * limit;
        const paged = filtered.slice(start, start + limit);

        return jsonResponse(200, {
          status: 'success',
          data: {
            items: paged,
            pagination: {
              page,
              limit,
              total: filtered.length,
              totalPages: Math.max(1, Math.ceil(filtered.length / limit)),
            },
          },
        });
      }

      if (url.includes('/users') && method === 'GET') {
        const scopedUsers = world.users.filter(
          (u) => u.organizationId === world.user.organizationId
        );
        return jsonResponse(200, {
          status: 'success',
          data: {
            items: scopedUsers,
            pagination: { page: 1, limit: 100, total: scopedUsers.length, totalPages: 1 },
          },
        });
      }

      return jsonResponse(200, { status: 'success', data: {} });
    });

  return { spy, calls };
}

async function renderApp(initialEntry: string) {
  await sessionTokenStore.setTokens({
    accessToken: 'access-token-batch4',
    refreshToken: 'refresh-token-batch4',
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

describe('Phase 8 Batch 4 — Notifications Center, Calendar & Audit Log', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    window.localStorage.clear();
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('supports user-scoped Notifications Center, error retry, duplicate-submit guard, mark-all-read, and unread count sync', async () => {
    const user = userEvent.setup();
    const actor = makeAuthUser();
    const world: Batch4World = {
      user: actor,
      users: [],
      notifications: [
        {
          id: 'notif-1',
          organizationId: actor.organizationId,
          userId: actor.id,
          type: 'TASK_ASSIGNED',
          title: 'Substation Check Assigned',
          message: 'Please inspect breaker B-14 before 17:00 UTC.',
          entityType: 'Task',
          entityId: 'task-101',
          isRead: false,
          readAt: null,
          createdAt: '2026-12-18T08:00:00.000Z',
        },
        {
          id: 'notif-2',
          organizationId: actor.organizationId,
          userId: actor.id,
          type: 'ISSUE_REPORTED',
          title: 'Sensor Calibration Blocker',
          message: 'Unit #4 reported telemetry drift.',
          entityType: 'Issue',
          entityId: 'issue-202',
          isRead: false,
          readAt: null,
          createdAt: '2026-12-18T09:00:00.000Z',
        },
        {
          id: 'notif-other-user',
          organizationId: actor.organizationId,
          userId: '99999999-9999-9999-9999-999999999999',
          type: 'SYSTEM',
          title: 'Private Other User Alert',
          message: 'Should never appear for actor',
          entityType: null,
          entityId: null,
          isRead: false,
          readAt: null,
          createdAt: '2026-12-18T09:30:00.000Z',
        },
      ],
      calendarEvents: [],
      auditLogs: [],
      failNotificationsList: true,
      delayMarkReadMs: 80,
    };

    const { calls } = createBatch4MockBackend(world);
    const { queryClient, unmount } = await renderApp('/notifications');

    expect(
      await screen.findByText('Notifications store unavailable', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    world.failNotificationsList = false;
    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect(await screen.findByText('Substation Check Assigned')).toBeInTheDocument();
    expect(screen.getByText('Sensor Calibration Blocker')).toBeInTheDocument();
    expect(screen.queryByText('Private Other User Alert')).not.toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: /Notifications \(2 unread\)/i })
    ).toBeInTheDocument();

    // Mark first unread notification read with duplicate-click guard
    const markButtons = screen.getAllByRole('button', { name: /mark read/i });
    await Promise.all([user.click(markButtons[0]), user.click(markButtons[0])]);

    await waitFor(() => {
      const readPatchCalls = calls.filter((c) => c.method === 'PATCH' && c.url.endsWith('/notif-1/read'));
      expect(readPatchCalls).toHaveLength(1);
      expect(
        screen.getByRole('button', { name: /Notifications \(1 unread\)/i })
      ).toBeInTheDocument();
    });

    // Unread filter displays only remaining unread item
    await user.click(screen.getByRole('button', { name: /unread \(1\)/i }));
    await waitFor(() => {
      expect(screen.queryByText('Substation Check Assigned')).not.toBeInTheDocument();
      expect(screen.getByText('Sensor Calibration Blocker')).toBeInTheDocument();
    });

    // Mark all read synchronizes unread count to 0 across Navbar + header
    await user.click(screen.getByRole('button', { name: /mark all read/i }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /Notifications \(0 unread\)/i })
      ).toBeInTheDocument();
      expect(screen.getByText('No unread notifications')).toBeInTheDocument();
    });

    queryClient.clear();
    unmount();
    world.user = makeAuthUser({
      id: '77777777-7777-7777-7777-777777777777',
      organizationId: '88888888-8888-8888-8888-888888888888',
      organization: {
        id: '88888888-8888-8888-8888-888888888888',
        name: 'Bravo Energy',
        slug: 'bravo',
        timezone: 'UTC',
        logoUrl: null,
      },
    });
    world.notifications = [
      {
        id: 'notif-bravo-1',
        organizationId: world.user.organizationId,
        userId: world.user.id,
        type: 'SYSTEM',
        title: 'Bravo Workspace Notice',
        message: 'Org B notification only',
        entityType: null,
        entityId: null,
        isRead: false,
        readAt: null,
        createdAt: '2026-12-18T10:00:00.000Z',
      },
    ];

    await renderApp('/notifications');
    expect(await screen.findByText('Bravo Workspace Notice')).toBeInTheDocument();
    expect(screen.queryByText('Sensor Calibration Blocker')).not.toBeInTheDocument();
  });

  it('supports Calendar navigation, event inspection, 90-day range validation, error retry, and org isolation', async () => {
    const user = userEvent.setup();
    const actor = makeAuthUser({ role: 'MANAGER' });
    const world: Batch4World = {
      user: actor,
      users: [],
      notifications: [],
      calendarEvents: [
        {
          id: 'task-ev-1',
          entityType: 'Task',
          entityId: 't-1',
          title: 'Grid Switchgear Inspection',
          date: '2026-12-15T14:00:00.000Z',
          status: 'IN_PROGRESS',
          priority: 'HIGH',
        },
        {
          id: 'project-ev-1',
          entityType: 'Project',
          entityId: 'p-1',
          title: 'Phase 4 Substation Rollout',
          date: '2027-01-10T10:00:00.000Z',
          status: 'ON_TRACK',
        },
      ],
      auditLogs: [],
      failCalendar: true,
    };

    const { calls } = createBatch4MockBackend(world);
    const { queryClient, unmount } = await renderApp('/calendar');

    expect(
      await screen.findByText('Calendar query failed', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    world.failCalendar = false;
    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect((await screen.findAllByText('Grid Switchgear Inspection')).length).toBeGreaterThan(0);

    // Switch to Agenda view and open event detail modal
    await user.click(screen.getByRole('button', { name: /^agenda$/i }));
    await user.click(screen.getByRole('button', { name: /inspect event/i }));
    expect(await screen.findByText('Calendar Event Detail')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^close$/i }));

    // Next month navigation moves to January 2027 and loads project milestone
    await user.click(screen.getByRole('button', { name: /next month/i }));
    expect((await screen.findAllByText('Phase 4 Substation Rollout')).length).toBeGreaterThan(0);

    // Enforce 90-day maximum range on custom inputs without calling backend
    const calendarCallsBeforeOver90 = calls.filter((c) => c.url.includes('/calendar/events')).length;
    const startInput = screen.getByLabelText(/start date/i);
    const endInput = screen.getByLabelText(/end date/i);

    fireEvent.change(startInput, { target: { value: '2026-01-01' } });
    fireEvent.change(endInput, { target: { value: '2026-06-01' } });

    expect(await screen.findByText('Calendar date range cannot exceed 90 days')).toBeInTheDocument();
    expect(calls.filter((c) => c.url.includes('/calendar/events')).length).toBe(
      calendarCallsBeforeOver90
    );

    // Enforce endDate >= startDate
    fireEvent.change(endInput, { target: { value: '2025-12-15' } });
    expect(await screen.findByText('End date cannot be earlier than start date')).toBeInTheDocument();

    // Organization isolation when switching organizations
    queryClient.clear();
    unmount();
    world.user = makeAuthUser({
      id: '88888888-8888-8888-8888-888888888881',
      organizationId: '99999999-9999-9999-9999-999999999991',
    });
    world.calendarEvents = [
      {
        id: 'orgb-task-1',
        entityType: 'Task',
        entityId: 't-orgb',
        title: 'Org B Turbine Audit',
        date: '2026-12-20T09:00:00.000Z',
        status: 'TODO',
      },
    ];

    await renderApp('/calendar');
    expect((await screen.findAllByText('Org B Turbine Audit')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Grid Switchgear Inspection')).not.toBeInTheDocument();
  });

  it('supports ADMIN Audit Log filtering, pagination, sensitive-field redaction, error retry, and org isolation', async () => {
    const user = userEvent.setup();
    const admin = makeAuthUser({ role: 'ADMIN' });
    const managerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

    const world: Batch4World = {
      user: admin,
      users: [
        {
          id: admin.id,
          organizationId: admin.organizationId,
          departmentId: null,
          email: admin.email,
          firstName: admin.firstName,
          lastName: admin.lastName,
          avatarUrl: null,
          role: 'ADMIN',
          timezone: 'UTC',
          isActive: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          department: null,
        },
        {
          id: managerId,
          organizationId: admin.organizationId,
          departmentId: null,
          email: 'ada@northstar.test',
          firstName: 'Ada',
          lastName: 'Lovelace',
          avatarUrl: null,
          role: 'MANAGER',
          timezone: 'UTC',
          isActive: true,
          createdAt: '2026-12-01T00:00:00.000Z',
          updatedAt: '2026-12-01T00:00:00.000Z',
          department: null,
        },
      ],
      notifications: [],
      calendarEvents: [],
      auditLogs: [
        ...Array.from({ length: 21 }, (_, idx) => ({
          id: `audit-${idx + 1}`,
          organizationId: admin.organizationId,
          actorId: idx === 0 ? managerId : admin.id,
          actor: {
            id: idx === 0 ? managerId : admin.id,
            firstName: idx === 0 ? 'Ada' : admin.firstName,
            lastName: idx === 0 ? 'Lovelace' : admin.lastName,
            email: idx === 0 ? 'ada@northstar.test' : admin.email,
            role: idx === 0 ? ('MANAGER' as const) : ('ADMIN' as const),
          },
          entityType: idx === 0 ? 'User' : 'Task',
          entityId: `11111111-1111-1111-1111-${String(idx + 1).padStart(12, '0')}`,
          action: idx === 0 ? 'USER_ROLE_CHANGED' : 'STATUS_CHANGE',
          previousState: JSON.stringify({ role: 'EMPLOYEE', passwordHash: 'secret-bcrypt' }),
          newState: JSON.stringify({ role: 'MANAGER', tokenHash: 'secret-hash' }),
          remarks: idx === 0 ? 'Promoted field lead' : `Updated status #${idx + 1}`,
          createdAt: `2026-12-18T10:${String(20 - idx).padStart(2, '0')}:00.000Z`,
        })),
      ],
      failAudit: true,
    };

    const { calls } = createBatch4MockBackend(world);
    const { queryClient, unmount } = await renderApp('/audit-log');

    expect(
      await screen.findByText('Audit service unavailable', {}, { timeout: 5000 })
    ).toBeInTheDocument();

    world.failAudit = false;
    await user.click(screen.getByRole('button', { name: /^retry$/i }));

    expect((await screen.findAllByText('Promoted field lead')).length).toBeGreaterThan(0);

    // Inspect entry detail and verify sensitive JSON keys are redacted
    const inspectButtons = screen.getAllByRole('button', { name: /^inspect$/i });
    await user.click(inspectButtons[0]);
    expect(await screen.findByText('Audit Entry Details')).toBeInTheDocument();
    expect(screen.queryByText(/secret-bcrypt/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/secret-hash/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/\[REDACTED\]/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: /close modal/i }));

    // Pagination moves to page 2
    await user.click(screen.getByRole('button', { name: /^next$/i }));
    expect((await screen.findAllByText('Updated status #21')).length).toBeGreaterThan(0);

    // Filter by action & actor resets page and sends proper query params
    await user.selectOptions(screen.getByLabelText(/filter by action/i), 'USER_ROLE_CHANGED');
    await user.selectOptions(screen.getByLabelText(/filter by actor/i), managerId);

    await waitFor(() => {
      const matchingCall = calls.find(
        (c) =>
          c.url.includes('/audit') &&
          c.url.includes('action=USER_ROLE_CHANGED') &&
          c.url.includes(`actorId=${managerId}`)
      );
      expect(matchingCall).toBeDefined();
    });

    // Invalid entityId UUID blocks request cleanly
    fireEvent.change(screen.getByLabelText(/filter by entity uuid/i), {
      target: { value: 'not-a-uuid' },
    });
    expect(await screen.findByText('Entity ID must be a valid UUID')).toBeInTheDocument();

    // Organization isolation check
    queryClient.clear();
    unmount();
    world.user = makeAuthUser({
      id: '33333333-3333-3333-3333-333333333339',
      organizationId: '44444444-4444-4444-4444-444444444449',
      role: 'ADMIN',
    });
    world.auditLogs = [
      {
        id: 'orgb-audit-1',
        organizationId: world.user.organizationId,
        actorId: world.user.id,
        actor: {
          id: world.user.id,
          firstName: 'OrgB',
          lastName: 'Admin',
          email: 'admin@orgb.test',
          role: 'ADMIN',
        },
        entityType: 'Organization',
        entityId: world.user.organizationId,
        action: 'ORG_SETTINGS_UPDATED',
        previousState: null,
        newState: null,
        remarks: 'Updated Org B timezone',
        createdAt: '2026-12-18T11:00:00.000Z',
      },
    ];

    await renderApp('/audit-log');
    expect((await screen.findAllByText('Updated Org B timezone')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Promoted field lead')).not.toBeInTheDocument();
  });

  it('restricts EMPLOYEE Audit Log view to task activity without org-wide entityType or actorId controls', async () => {
    const employee = makeAuthUser({
      id: '55555555-5555-5555-5555-555555555555',
      role: 'EMPLOYEE',
      email: 'grace@northstar.test',
      firstName: 'Grace',
      lastName: 'Hopper',
    });

    const world: Batch4World = {
      user: employee,
      users: [],
      notifications: [],
      calendarEvents: [],
      auditLogs: [
        {
          id: 'task-act-1',
          organizationId: employee.organizationId,
          actorId: employee.id,
          actor: {
            id: employee.id,
            firstName: 'Grace',
            lastName: 'Hopper',
            email: employee.email,
            role: 'EMPLOYEE',
          },
          entityType: 'Task',
          entityId: '66666666-6666-6666-6666-666666666666',
          task: {
            id: '66666666-6666-6666-6666-666666666666',
            title: 'Verify Relay Telemetry',
          },
          action: 'STATUS_CHANGE',
          previousState: 'TODO',
          newState: 'IN_PROGRESS',
          remarks: 'Started diagnostics on field relay',
          createdAt: '2026-12-18T10:30:00.000Z',
        },
      ],
    };

    const { calls } = createBatch4MockBackend(world);
    await renderApp('/audit-log');

    expect(
      await screen.findByText(/Employee access is strictly limited to activity on your assigned/i)
    ).toBeInTheDocument();
    expect((await screen.findAllByText('Verify Relay Telemetry')).length).toBeGreaterThan(0);

    // Organization-wide entityType & actor filters must not render or trigger /users calls for EMPLOYEE
    expect(screen.queryByLabelText(/filter by entity type/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/filter by actor/i)).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.includes('/users'))).toBe(false);
  });
});
