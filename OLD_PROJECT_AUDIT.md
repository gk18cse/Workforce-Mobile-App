# Old Project Audit Report

**Audited Project:** `C:\Users\Dhikshanya\Downloads\workforce-activity-workflow-management-main\workforce-activity-workflow-management-main`  
**Audit Date:** 2026-12-12  
**Audit Scope:** Full static inspection of backend, database schema, frontend, configuration, scripts, and dependencies. *(Runtime execution and automated tests were not run; no test suite exists in the old project.)*

---

## 1. Executive Summary

The old project (`workflow-platform`) is a React + Vite + Tailwind CSS frontend paired with an Express.js + TypeScript + Prisma + MySQL backend. While the Prisma schema and backend controllers lay out a reasonable domain model for **Organizations, Departments, Users, Workflows, WorkflowStages, Tasks, Issues, Approvals, and TaskActivityLogs**, the application has **critical security flaws**, **disconnected frontend/backend layers**, and **widespread reliance on hardcoded mock data**.

Key systemic problems:
1. **Broken Security Model:** Public self-registration allows `ADMIN` role assignment, JWT secret has a hardcoded fallback, login falls back to a fake offline `demo-jwt-token-2026` session, and most `GET`/`PUT` endpoints lack organization-scoping (IDOR) and role checks.
2. **Frontend–Backend Disconnect:** Out of 15+ frontend pages and 3 role-specific dashboards, almost all pages import static arrays from `frontend/src/services/mockData.ts` instead of calling `api.ts`. The two pages that *do* call the backend (`AuditLogPage.tsx` and `IssuesPage.tsx`) expect nested `activityLogs` and `issues` arrays that `GET /api/tasks` does not return.
3. **Missing Input Validation & Transactions:** `zod` is installed in `backend/package.json` but unused. Multi-step mutations (issue reporting + task blocking, issue resolution + task unblocking, approval processing + stage transition) run without `prisma.$transaction`.
4. **No Automated Tests & No Mobile Support:** Zero unit, integration, or E2E tests exist. The UI is desktop-first with a fixed sidebar and no Capacitor/Android configuration.

---

## 2. Severity Summary (Confirmed Code Issues)

| Severity | Count | Key Areas |
| :--- | :---: | :--- |
| **CRITICAL** | 4 | Public `ADMIN` registration, hardcoded JWT secret fallback, client-side demo auth bypass / `switchDemoRole`, cross-organization IDOR on `GET`/`PUT` endpoints |
| **HIGH** | 6 | Unused `zod` / missing input validation, missing RBAC on task/issue routes, missing DB transactions, seeded default password (`password123`) & auto-seeding on startup, `ProtectedRoute` missing on `/users` & `/departments` at route level, `cors()` wide open |
| **MEDIUM** | 7 | Incomplete/fake forgot-password flow, `AuditLogPage` & `IssuesPage` API contract mismatch, `search` overwriting `OR` clause in `getTasks`, `JWT_EXPIRES_IN` ignored in `jwt.sign`, unused `AdminDashboard`/`ManagerDashboard`/`EmployeeDashboard` + chart bug, hardcoded mock notifications/settings, `req.ip` trusted without proxy config |
| **LOW** | 4 | Redundant `role` + `roleEnum` on `User`, `errorHandler` exposing raw `err.message` in production, `localStorage` used for JWT storage, `App.tsx` `/approvals` routing to `TasksPage` |
| **INFORMATIONAL** | 3 | Zero automated tests, unused dependencies/pages (`mockData.ts` divergence), `scripts/dev.js` bundling local MySQL startup |

---

## 3. Detailed Findings

### CRITICAL Findings

#### [CRIT-01] Public Self-Registration Allows `ADMIN` Role Assignment
- **File:** `backend/src/controllers/authController.ts` (Lines 11–29), `frontend/src/pages/LoginPage.tsx` (Lines 720–740)
- **Problem:** `POST /api/auth/register` accepts `role` directly from `req.body` and assigns `ADMIN`, `MANAGER`, or `EMPLOYEE` to any unauthenticated caller. Furthermore, if `organizationSlug` is omitted or not found, it falls back to `prisma.organization.findFirst()`, joining the attacker to the existing organization as an `ADMIN`.
- **Impact:** Complete privilege escalation and full administrative takeover of the default organization by any anonymous user.
- **Recommended Fix:** Remove `role` from public registration (or restrict public signup to creating a new organization where the creator is `ADMIN` only for their own newly created org, while joining an existing org requires an admin-issued invite token and defaults to `EMPLOYEE`).

#### [CRIT-02] Hardcoded JWT Secret Fallback
- **File:** `backend/src/middlewares/authMiddleware.ts` (Line 6), `backend/src/controllers/authController.ts` (Line 8)
- **Problem:** Both files define `const JWT_SECRET = process.env.JWT_SECRET || 'workflow_management_super_secret_jwt_key_2026';`.
- **Impact:** If `JWT_SECRET` is unset or misconfigured in any environment, any attacker who reads the source code can forge valid JWTs for any `userId`, `role`, and `organizationId`.
- **Recommended Fix:** Fail fast at application startup if `process.env.JWT_SECRET` is missing or shorter than 32 characters. Never provide a hardcoded fallback string.

#### [CRIT-03] Client-Side Demo Auth Bypass & `switchDemoRole`
- **File:** `frontend/src/pages/LoginPage.tsx` (Lines 67–68, 85–91, 159–174, 240–254), `frontend/src/context/AuthContext.tsx` (Lines 71–91)
- **Problem:**
  1. `LoginPage.tsx` pre-fills `admin@acme.com` / `password123` and includes a 1-click persona switcher with hardcoded credentials.
  2. When the backend is unreachable or returns a 5xx error, `LoginPage.tsx` catches the error and logs the user in with `'demo-jwt-token-2026'` and a forged `ADMIN` user object.
  3. `AuthContext.tsx` exposes `switchDemoRole(role)` which overwrites `user` in `localStorage` with an `ADMIN`/`MANAGER`/`EMPLOYEE` object.
- **Impact:** Client-side authentication can be bypassed whenever the API fails or via `localStorage` manipulation, and demo credentials are exposed in production bundles.
- **Recommended Fix:** Remove all hardcoded demo credentials, offline auth fallbacks, and `switchDemoRole` from the production app. Always verify sessions via `GET /api/auth/me` on startup.

#### [CRIT-04] Cross-Organization Data Leakage & Unauthorized Modification (IDOR)
- **Files:**
  - `backend/src/controllers/userController.ts`: `getUserById` (Line 60), `updateUserRoleDepartment` (Line 96)
  - `backend/src/controllers/workflowController.ts`: `getWorkflowById` (Line 33), `updateWorkflow` (Line 123), `deleteWorkflow` (Line 156)
  - `backend/src/controllers/taskController.ts`: `getTaskById` (Line 82), `updateTask` (Line 218), `reportTaskIssue` (Line 400), `resolveTaskIssue` (Line 455), `processApproval` (Line 521)
- **Problem:** All `get*ById`, `update*`, `delete*`, `reportTaskIssue`, `resolveTaskIssue`, and `processApproval` handlers query by `id` alone (`where: { id }`) without filtering or checking `organizationId === req.user.organizationId`.
- **Impact:** Any authenticated user (or `MANAGER`/`ADMIN` of Organization A) can read, modify, or delete users, workflows, tasks, issues, and approvals belonging to Organization B simply by supplying a UUID.
- **Recommended Fix:** Enforce `organizationId: req.user.organizationId` in every single query/mutation, or use a tenant-scoped service layer that requires `organizationId` on all lookups.

---

### HIGH Findings

#### [HIGH-01] Missing Input Validation (`zod` Installed but Unused)
- **File:** `backend/package.json` (Line 23), all controllers in `backend/src/controllers/`
- **Problem:** `zod` is listed in `dependencies` but never imported. Controllers destructure `req.body` and pass values directly to Prisma (e.g., `roleEnum`, `priority`, `status`, `dueDate`, `estimatedHours`, `stages`). Invalid `new Date(dueDate)` or malformed `parseFloat(estimatedHours)` (`NaN`) or invalid Prisma enum strings cause unhandled 500 errors or unexpected `null`/state updates.
- **Impact:** Fragile API behavior, unhandled 500 errors, and potential mass-assignment or invalid state transitions.
- **Recommended Fix:** Add a `validate(schema)` middleware using `zod` for `req.body`, `req.query`, and `req.params` on every route.

#### [HIGH-02] Missing Role-Based & Ownership Authorization on Task and Issue Routes
- **File:** `backend/src/routes/taskRoutes.ts` (Lines 18–26), `backend/src/controllers/taskController.ts`
- **Problem:**
  - `GET /api/tasks/:id`: Any `EMPLOYEE` in the org can view any task by ID, even if not assigned to them or created by them (unlike `GET /api/tasks` which filters `EMPLOYEE` to `assigneeId` or `creatorId`).
  - `POST /api/tasks`: Any `EMPLOYEE` can create tasks and assign them to anyone (`assigneeId`).
  - `PUT /api/tasks/:id`: Any `EMPLOYEE` can modify *any* task in the org—changing `title`, `priority`, `assigneeId`, `dueDate`, or `status` directly (e.g., setting `status: 'COMPLETED'` directly via `req.body.status` to bypass approval-gated stages!).
  - `PUT /api/tasks/:id/issues/:issueId/resolve`: Any `EMPLOYEE` can resolve any issue and unblock any task.
- **Impact:** Employees can bypass manager approval gates by setting `status: 'COMPLETED'` directly, reassign tasks, or edit tasks they do not own.
- **Recommended Fix:** Enforce strict RBAC and ownership checks: Employees can only view/update tasks assigned to them (and only allowed fields like `actualHours`, `status` within non-gated transitions), cannot bypass `requiresApproval` stages via `status`, and only Managers/Admins (or authorized roles) can assign tasks or resolve/close blockers as policy dictates.

#### [HIGH-03] Missing Database Transactions on Multi-Step Operations
- **File:** `backend/src/controllers/taskController.ts` (Lines 405–433, 460–494, 530–561)
- **Problem:**
  - `reportTaskIssue`: Creates `Issue`, updates `Task.status` to `BLOCKED`, then writes `TaskActivityLog` as 3 separate queries.
  - `resolveTaskIssue`: Updates `Issue`, counts remaining open issues, updates `Task.status`, then writes `TaskActivityLog` as separate queries.
  - `processApproval`: Updates `Approval`, updates `Task` stage/status, then writes `TaskActivityLog` as separate queries. Moreover, there is no check that `approval.status === 'PENDING'` before re-processing!
- **Impact:** Partial failures leave database state inconsistent (e.g., issue created but task not marked `BLOCKED`, or approval processed twice).
- **Recommended Fix:** Wrap multi-step state mutations + audit log writes inside `prisma.$transaction(async (tx) => { ... })`, and guard `processApproval` against non-`PENDING` approvals.

#### [HIGH-04] Auto-Seeding Default Weak Credentials on Every Server Startup
- **File:** `backend/src/index.ts` (Line 41), `backend/src/utils/seed.ts` (Lines 61–116)
- **Problem:** `seedInitialData()` runs unconditionally inside `app.listen()` on every boot and creates `admin@acme.com`, `manager@acme.com`, and `employee@acme.com` with password `password123`.
- **Impact:** If deployed to staging or production, well-known admin credentials are automatically created.
- **Recommended Fix:** Move seeding to an explicit CLI script (`prisma/seed.ts`) run only in local dev/test, never inside `app.listen()`.

#### [HIGH-05] Missing Route-Level Role Guards in Frontend Router
- **File:** `frontend/src/App.tsx` (Lines 55–176)
- **Problem:** `ProtectedRoute` supports `allowedRoles`, and `Sidebar.tsx` hides links by role, but `App.tsx` wraps all routes in `<Route element={<ProtectedRoute />}>` *without* passing `allowedRoles` to `/users`, `/departments`, `/analytics`, `/workforce`, or `/approvals`.
- **Impact:** An `EMPLOYEE` can navigate directly to `/users` or `/departments` via URL. (Frontend UI hiding is not authorization, though backend must still enforce it.)
- **Recommended Fix:** Apply `allowedRoles` on role-restricted routes in `App.tsx` in addition to strict backend enforcement.

#### [HIGH-06] Unrestricted CORS Configuration
- **File:** `backend/src/index.ts` (Line 17)
- **Problem:** `app.use(cors());` allows any origin (`*`) to make cross-origin requests.
- **Impact:** Weakens browser origin isolation; should be explicitly configured for the Capacitor/web origins (`capacitor://localhost`, `http://localhost`, and deployed web domain).
- **Recommended Fix:** Configure `cors({ origin: allowedOrigins, credentials: true })` from environment config.

---

### MEDIUM Findings

#### [MED-01] `getTasks` Search Filter Overwrites Employee Ownership `OR` Clause
- **File:** `backend/src/controllers/taskController.ts` (Lines 39–52)
- **Problem:**
  ```ts
  if (myTasks === 'true' || userRole === 'EMPLOYEE') {
    whereClause.OR = [{ assigneeId: userId }, { creatorId: userId }];
  }
  if (search) {
    whereClause.OR = [{ title: { contains: searchStr } }, { description: { contains: searchStr } }];
  }
  ```
  When `search` is provided by an `EMPLOYEE`, `whereClause.OR` is **overwritten**, completely removing the `assigneeId`/`creatorId` restriction!
- **Impact:** Any `EMPLOYEE` can read all tasks across the organization simply by passing `?search=a`.
- **Recommended Fix:** Combine conditions using `whereClause.AND = [ ... ]`.

#### [MED-02] `AuditLogPage.tsx` and `IssuesPage.tsx` Broken API Contracts
- **File:** `frontend/src/pages/AuditLogPage.tsx` (Lines 16–22), `frontend/src/pages/IssuesPage.tsx` (Lines 21, 103)
- **Problem:** Both pages call `taskApi.getTasks()` and read `t.activityLogs` or `task.issues`. However, `getTasks` in `taskController.ts` only includes `_count: { activityLogs, issues, approvals }`, never the actual arrays.
- **Impact:** `AuditLogPage` always renders empty ("No Audit Logs Captured Yet"), and `IssuesPage` renders blocked tasks with no issues inside them. *(Needs runtime verification to confirm exact UI behavior, but statically confirmed from controller `include` vs page property access.)*
- **Recommended Fix:** Create dedicated backend endpoints `GET /api/audit-logs` and `GET /api/issues` (plus `GET /api/approvals`) with proper pagination and filtering.

#### [MED-03] Incomplete / Fake Forgot Password Flow
- **File:** `frontend/src/pages/LoginPage.tsx` (Lines 263–277)
- **Problem:** `handleForgotSubmit` uses a `setTimeout` of 900ms and shows a fake success message without calling any backend endpoint. No password reset token model or endpoint exists.
- **Impact:** Users cannot reset forgotten passwords.
- **Recommended Fix:** Implement a real password reset flow (hashed reset token with expiry in DB + email delivery + reset endpoint).

#### [MED-04] `JWT_EXPIRES_IN` Environment Variable Ignored
- **File:** `backend/src/controllers/authController.ts` (Lines 9, 80, 139)
- **Problem:** `JWT_EXPIRES_IN` is read on line 9, but `jwt.sign(..., { expiresIn: '24h' })` hardcodes `'24h'`. Also, there is no refresh token mechanism or token revocation.
- **Impact:** Token lifetime cannot be configured via `.env`, and mobile users would be forced to re-login every 24h (or tokens cannot be revoked on logout/password change).
- **Recommended Fix:** Implement short-lived access tokens + revocable refresh tokens stored hashed in the database.

#### [MED-05] Unused Role Dashboards & Chart Data Bug
- **File:** `frontend/src/components/dashboard/AdminDashboard.tsx` (Line 51), `ManagerDashboard.tsx`, `EmployeeDashboard.tsx`, `DashboardPage.tsx`
- **Problem:** The three role dashboards (`AdminDashboard`, `ManagerDashboard`, `EmployeeDashboard`) are not imported or rendered anywhere in `App.tsx` or `DashboardPage.tsx`. Additionally, `AdminDashboard.tsx` line 51 has `{ name: 'Blocked', value: '#E11D48' }` (a string color in the `value` field instead of a number). All four dashboards use hardcoded mock numbers.
- **Impact:** Dead code and broken chart data if ever rendered.
- **Recommended Fix:** Build a single unified or role-aware Dashboard backed by real `/api/analytics/dashboard` data.

#### [MED-06] `NotificationsPage`, `Navbar`, and `SettingsPage` Are 100% Local State
- **File:** `frontend/src/pages/NotificationsPage.tsx`, `frontend/src/components/layout/Navbar.tsx` (Lines 38–43), `frontend/src/pages/SettingsPage.tsx`
- **Problem:** Notifications are hardcoded arrays in component state; `SettingsPage` shows a success toast without persisting anything to the backend.
- **Impact:** Notification badges ("4", "3" in `Sidebar.tsx` and `Navbar.tsx`) and settings changes are fake and reset on reload.
- **Recommended Fix:** Add `Notification` and `UserSettings`/`OrganizationSettings` persistence in Prisma + backend APIs.

#### [MED-07] `req.ip` Logged Without `trust proxy` Configuration
- **File:** `backend/src/controllers/taskController.ts` (Lines 196, 308, 372, 432, 493, 560)
- **Problem:** `req.ip` is recorded in `TaskActivityLog`, but `app.set('trust proxy', ...)` is not configured in `index.ts`.
- **Impact:** Behind a reverse proxy (Nginx, Cloud Run, etc.), `req.ip` will always log `127.0.0.1` or the proxy IP instead of the client IP.
- **Recommended Fix:** Configure `trust proxy` explicitly based on deployment environment.

---

### LOW & INFORMATIONAL Findings

- **[LOW-01] Redundant Role Columns on `User`:** `backend/prisma/schema.prisma` stores both `roleId` (FK to `Role`) and `roleEnum` (`UserRole`), creating a risk of desynchronization.
- **[LOW-02] Error Handler Leaks Internal Error Messages:** `backend/src/middlewares/errorMiddleware.ts` returns `err.message` even for unexpected 500 errors (e.g., Prisma/SQL errors) in production.
- **[LOW-03] `localStorage` Token Storage:** `AuthContext.tsx` and `api.ts` store JWTs in `localStorage`. On Capacitor Android, `@capacitor/preferences` or secure storage / HttpOnly cookies (for web) should be evaluated carefully.
- **[LOW-04] `/approvals` Route Aliased to `TasksPage`:** `App.tsx` line 97–102 maps `/approvals` to `<TasksPage />`, which uses `mockData.ts` and has no approval queue UI.
- **[INFO-01] Zero Automated Tests:** Neither `backend` nor `frontend` has any test runner or test files.
- **[INFO-02] `mockData.ts` Divergence:** `mockData.ts` defines `Project`, `CalendarEvent`, `Employee` (with `workload`, `team`, `phone`), and `ActivityEvent` types that do not exist in the Prisma schema.
- **[INFO-03] Local MySQL Auto-Bootstrap (`scripts/dev.js`):** `scripts/dev.js` expects `C:/Program Files/MySQL/MySQL Server 8.4` and stores `.mysql-data` inside `backend/`. Useful only as a local dev convenience reference, not for production or mobile builds.

---

## 4. Confirmed Code Issues vs. Needs Runtime Testing

- **Confirmed by Static Code Inspection:**
  - All security issues (`CRIT-01` through `CRIT-04`, `HIGH-01` through `HIGH-06`, `MED-01`, `MED-03`, `MED-04`, `LOW-01` through `LOW-04`).
  - Mock-data usage in `DashboardPage`, `TasksPage`, `WorkflowsPage`, `WorkforcePage`, `UsersPage`, `DepartmentsPage`, `ProjectsPage`, `CalendarPage`, `AnalyticsPage`, `ActivityPage`, `NotificationsPage`, `SettingsPage`.
  - API response shape mismatch in `AuditLogPage.tsx` and `IssuesPage.tsx`.
  - Typo/bug in `AdminDashboard.tsx` line 51 (`value: '#E11D48'`).
- **Needs Runtime Testing (not executed during audit):**
  - Whether `backend/prisma/migrations/20261008085600_init/migration.sql` applies cleanly on MySQL 8.x.
  - Whether `frontend` builds cleanly with `tsc && vite build` (e.g., `AdminDashboard.tsx` line 51 or `framer-motion` v14 types).
  - End-to-end runtime behavior of `POST /api/tasks`, `PUT /api/tasks/:id` approval gating, and `POST /api/workflows`.

---

## 5. Files Inspected

All source, config, schema, and script files in the old project were inspected (excluding `node_modules/`, `.git/`, and binary font files `SRATOME-*.woff2`).
