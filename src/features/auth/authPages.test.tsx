import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ProtectedRoute } from '../../app/ProtectedRoute';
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

function emptyDashboardResponse(role: 'ADMIN' | 'MANAGER' | 'EMPLOYEE', url: string): Response | null {
  if (url.endsWith('/analytics/dashboard')) {
    return jsonResponse(200, {
      status: 'success',
      data: {
        role,
        totalTasks: 0,
        overdueTasks: 0,
        tasksByStatus: {},
        tasksByPriority: {},
        openIssuesCount: 0,
        pendingApprovalsCount: 0,
        unreadNotifications: 0,
        totalProjectsCount: 0,
        myAttendanceToday: { minutesLogged: 0, isCheckedIn: false },
        ...(role !== 'EMPLOYEE'
          ? { activeUsersCount: 1, totalDepartmentsCount: 0, activeCheckInsCount: 0 }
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
        attendanceSummary: { completedSessions: 0, totalMinutes: 0, totalHours: 0 },
      },
    });
  }
  if (url.endsWith('/attendance/today')) {
    return jsonResponse(200, {
      status: 'success',
      data: {
        localDate: '2026-12-17',
        timezone: 'UTC',
        isCheckedIn: false,
        activeSession: null,
        sessions: [],
        totalMinutesToday: 0,
      },
    });
  }
  if (url.includes('/notifications')) {
    return jsonResponse(200, {
      status: 'success',
      data: { items: [], unreadCount: 0, pagination: { page: 1, limit: 8, total: 0, totalPages: 1 } },
    });
  }
  if (url.includes('/calendar/events')) {
    return jsonResponse(200, {
      status: 'success',
      data: { range: { startDate: '2026-12-17', endDate: '2026-12-31' }, events: [] },
    });
  }
  if (
    url.includes('/tasks') ||
    url.includes('/projects') ||
    url.includes('/departments') ||
    url.includes('/users') ||
    url.includes('/approvals') ||
    url.includes('/issues') ||
    url.includes('/audit')
  ) {
    return jsonResponse(200, {
      status: 'success',
      data: { items: [], pagination: { page: 1, limit: 6, total: 0, totalPages: 1 } },
    });
  }
  return null;
}

const adminUser: AuthUser = {
  id: '11111111-1111-1111-1111-111111111111',
  organizationId: '22222222-2222-2222-2222-222222222222',
  departmentId: null,
  email: 'admin@northstar.test',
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
  department: null,
};

function renderAuthRoute(initialEntry: string) {
  const queryClient = createAppQueryClient();
  return render(
    <AppProviders queryClient={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>
  );
}

describe('Phase 6 Auth Screens, Validation, Security & Protected Routes', () => {
  beforeEach(async () => {
    window.localStorage.clear();
    document.documentElement.classList.remove('light', 'dark');
    sessionTokenStore.setAdapter(new MemoryStorageAdapter());
    await sessionTokenStore.clear();
  });

  it('renders clean login screen without demo personas or prefilled credentials, validates inputs, prevents duplicate submit, and signs in/out via backend', async () => {
    const user = userEvent.setup();
    let loginCallCount = 0;

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/login')) {
          loginCallCount += 1;
          await new Promise((resolve) => setTimeout(resolve, 25));
          return jsonResponse(200, {
            status: 'success',
            data: {
              user: adminUser,
              accessToken: 'login-access-token',
              refreshToken: 'login-refresh-token',
            },
          });
        }
        if (url.endsWith('/auth/me')) {
          const auth = (init?.headers as Record<string, string>)?.Authorization;
          expect(auth).toBe('Bearer login-access-token');
          return jsonResponse(200, {
            status: 'success',
            data: { user: adminUser },
          });
        }
        if (url.endsWith('/auth/logout')) {
          return jsonResponse(200, {
            status: 'success',
            data: { message: 'Logged out successfully' },
          });
        }
        const dash = emptyDashboardResponse('ADMIN', url);
        if (dash) return dash;
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    renderAuthRoute('/login');

    const emailInput = (await screen.findByLabelText(/work email/i, {}, { timeout: 5000 })) as HTMLInputElement;
    const passwordInput = screen.getByLabelText(/^password/i) as HTMLInputElement;
    expect(emailInput.value).toBe('');
    expect(passwordInput.value).toBe('');
    expect(screen.queryByText(/instant demo personas/i)).not.toBeInTheDocument();

    const submitButton = screen.getByRole('button', { name: /sign in to platform/i });
    await user.click(submitButton);

    expect(await screen.findByText(/email address is required/i)).toBeInTheDocument();
    expect(screen.getByText(/password is required/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.type(emailInput, 'invalid-email');
    await user.type(passwordInput, 'StrongPass!2026');
    await user.click(submitButton);
    expect(await screen.findByText(/enter a valid email address/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.clear(emailInput);
    await user.type(emailInput, 'admin@northstar.test');
    await user.dblClick(submitButton);

    expect(await screen.findByRole('heading', { name: /organization overview/i })).toBeInTheDocument();
    expect(loginCallCount).toBe(1);
    expect(screen.getAllByText('ADMIN').length).toBeGreaterThan(0);
    expect(screen.getAllByText(/Northstar Field Ops/).length).toBeGreaterThan(0);

    await user.click(screen.getAllByRole('button', { name: /sign out/i })[0]);
    expect(await screen.findByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    expect(sessionTokenStore.getAccessToken()).toBeNull();
    await expect(sessionTokenStore.getRefreshToken()).resolves.toBeNull();
  });

  it('validates organization registration form without public role selection and submits strict /auth/register-org payload', async () => {
    const user = userEvent.setup();
    const captured: { body?: Record<string, unknown> } = {};

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/register-org')) {
          captured.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse(201, {
            status: 'success',
            data: {
              organization: adminUser.organization,
              user: adminUser,
              accessToken: 'reg-access-token',
              refreshToken: 'reg-refresh-token',
            },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, { status: 'success', data: { user: adminUser } });
        }
        const dash = emptyDashboardResponse('ADMIN', url);
        if (dash) return dash;
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    renderAuthRoute('/register-org');

    const submitButton = await screen.findByRole('button', { name: /create organization/i });
    expect(screen.queryByText(/initial role assignment/i)).not.toBeInTheDocument();
    await user.click(submitButton);

    expect(await screen.findByText(/organization name must be at least 2 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/first name is required/i)).toBeInTheDocument();
    expect(screen.getByText(/password must be at least 8 characters long/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/organization name/i), 'Northstar Field Ops');
    await user.type(screen.getByLabelText(/workspace slug/i), 'Invalid Slug!');
    await user.type(screen.getByLabelText(/first name/i), 'Ada');
    await user.type(screen.getByLabelText(/last name/i), 'Lovelace');
    await user.type(screen.getByLabelText(/work email/i), 'admin@northstar.test');
    await user.type(screen.getByLabelText(/^password \(8\+ chars\)/i, { selector: 'input' }), 'StrongPass!2026');
    await user.type(screen.getByLabelText(/confirm password/i, { selector: 'input' }), 'Mismatch!2026');
    await user.click(submitButton);

    expect(await screen.findByText(/organization slug must be 2–80 characters/i)).toBeInTheDocument();
    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/workspace slug/i));
    await user.clear(screen.getByLabelText(/confirm password/i, { selector: 'input' }));
    await user.type(screen.getByLabelText(/confirm password/i, { selector: 'input' }), 'StrongPass!2026');
    await user.click(submitButton);

    expect(await screen.findByRole('heading', { name: /organization overview/i })).toBeInTheDocument();
    expect(captured.body).toBeDefined();
    expect(captured.body?.role).toBeUndefined();
    expect(captured.body?.confirmPassword).toBeUndefined();
    expect(captured.body?.organizationSlug).toBeUndefined();
    expect(captured.body?.organizationName).toBe('Northstar Field Ops');
    expect(captured.body?.email).toBe('admin@northstar.test');
  });

  it('validates accept-invite form, prefills URL token, and joins via /auth/accept-invite', async () => {
    const user = userEvent.setup();
    const capturedInvite: { body?: Record<string, unknown> } = {};
    const rawToken = 'abcdef1234567890abcdef1234567890';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/auth/accept-invite')) {
          capturedInvite.body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          return jsonResponse(201, {
            status: 'success',
            data: {
              organization: adminUser.organization,
              user: { ...adminUser, role: 'EMPLOYEE' },
              accessToken: 'invite-access-token',
              refreshToken: 'invite-refresh-token',
            },
          });
        }
        if (url.endsWith('/auth/me')) {
          return jsonResponse(200, {
            status: 'success',
            data: { user: { ...adminUser, role: 'EMPLOYEE' } },
          });
        }
        const dash = emptyDashboardResponse('EMPLOYEE', url);
        if (dash) return dash;
        throw new Error(`Unexpected fetch URL: ${url}`);
      });

    renderAuthRoute(`/accept-invite?token=${rawToken}`);

    const tokenInput = (await screen.findByLabelText(/invitation token/i)) as HTMLInputElement;
    expect(tokenInput.value).toBe(rawToken);

    const submitButton = screen.getByRole('button', { name: /accept invitation/i });
    await user.click(submitButton);
    expect(await screen.findByText(/first name is required/i)).toBeInTheDocument();
    expect(fetchSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/first name/i), 'Grace');
    await user.type(screen.getByLabelText(/last name/i), 'Hopper');
    await user.type(screen.getByLabelText(/^password/i, { selector: 'input' }), 'MemberPass!2026');
    await user.type(screen.getByLabelText(/confirm password/i, { selector: 'input' }), 'MemberPass!2026');
    await user.click(submitButton);

    expect(await screen.findByRole('heading', { name: /my workspace/i })).toBeInTheDocument();
    expect(screen.getAllByText('EMPLOYEE').length).toBeGreaterThan(0);
    expect(capturedInvite.body?.token).toBe(rawToken);
    expect(capturedInvite.body?.confirmPassword).toBeUndefined();
  });

  it('validates forgot-password and reset-password flows and discloses email delivery limits', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/forgot-password')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            message: 'If an account with that email exists, a password reset link has been sent.',
          },
        });
      }
      if (url.endsWith('/auth/reset-password')) {
        return jsonResponse(200, {
          status: 'success',
          data: {
            message: 'Password has been reset successfully. Please sign in again.',
          },
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const { unmount } = renderAuthRoute('/forgot-password');
    const forgotBtn = await screen.findByRole('button', { name: /request reset token/i });
    await user.click(forgotBtn);
    expect(await screen.findByText(/email address is required/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/account email/i), 'ada@northstar.test');
    await user.click(forgotBtn);
    expect(await screen.findByText(/outbound email delivery/i)).toBeInTheDocument();
    unmount();

    renderAuthRoute('/reset-password?token=resettoken1234567890abcdef');
    const resetBtn = await screen.findByRole('button', { name: /^reset password$/i });
    await user.click(resetBtn);
    expect(await screen.findByText(/password must be at least 8 characters long/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^new password/i, { selector: 'input' }), 'NewStrong!2026');
    await user.type(screen.getByLabelText(/confirm new password/i, { selector: 'input' }), 'NewStrong!2026');
    await user.click(resetBtn);

    expect(
      await screen.findByText(/password has been reset successfully\. please sign in again\./i)
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /sign in with your new password/i })).toBeInTheDocument();
  });

  it('enforces ProtectedRoute redirects for unauthenticated users and role restrictions for authenticated users', async () => {
    const queryClient = createAppQueryClient();

    // 1. Unauthenticated access to protected route redirects to /login
    const unauthRender = render(
      <AppProviders queryClient={queryClient}>
        <MemoryRouter initialEntries={['/admin-only']}>
          <Routes>
            <Route path="/login" element={<h1>Login Screen</h1>} />
            <Route
              path="/admin-only"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <div>Secret Admin Area</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AppProviders>
    );

    expect(await screen.findByRole('heading', { name: 'Login Screen' })).toBeInTheDocument();
    unauthRender.unmount();

    // 2. Authenticated EMPLOYEE blocked from ADMIN-only route
    await sessionTokenStore.setTokens({
      accessToken: 'emp-access-token',
      refreshToken: 'emp-refresh-token',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(200, {
        status: 'success',
        data: { user: { ...adminUser, role: 'EMPLOYEE' } },
      })
    );

    render(
      <AppProviders queryClient={createAppQueryClient()}>
        <MemoryRouter initialEntries={['/admin-only']}>
          <Routes>
            <Route path="/login" element={<h1>Login Screen</h1>} />
            <Route
              path="/admin-only"
              element={
                <ProtectedRoute allowedRoles={['ADMIN']}>
                  <div>Secret Admin Area</div>
                </ProtectedRoute>
              }
            />
          </Routes>
        </MemoryRouter>
      </AppProviders>
    );

    expect(await screen.findByRole('heading', { name: /access restricted/i })).toBeInTheDocument();
    expect(screen.queryByText('Secret Admin Area')).not.toBeInTheDocument();
  });

  it('handles expired stored sessions on startup via /auth/refresh and redirects to login with notice', async () => {
    await sessionTokenStore.setTokens({
      accessToken: '',
      refreshToken: 'expired-stored-refresh-token',
    });

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse(401, {
        status: 'error',
        statusCode: 401,
        message: 'Refresh token expired',
      })
    );

    renderAuthRoute('/');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /welcome back/i })).toBeInTheDocument();
    });
    expect(screen.getByText(/your previous session expired/i)).toBeInTheDocument();
    await expect(sessionTokenStore.getRefreshToken()).resolves.toBeNull();
  });
});
