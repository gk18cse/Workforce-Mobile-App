# Final Implementation Plan — Workforce Mobile App

**Target Project (New):** `C:\Users\Dhikshanya\OneDrive\Desktop\Workforce-Mobile-App`  
**Reference Project (Old, Read-Only):** `C:\Users\Dhikshanya\Downloads\workforce-activity-workflow-management-main\workforce-activity-workflow-management-main`  
**Date:** 2026-12-12  
**Status:** Architecture & Implementation Plan Finalized (Pre-Development)

---

## 1. Project Overview

The **Workforce Mobile App** is a new, production-grade **Android Mobile Application + Responsive Web Application** for Workforce Activity & Workflow Management.

This plan incorporates all findings from the five audit documents:
- [OLD_PROJECT_AUDIT.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/OLD_PROJECT_AUDIT.md)
- [FEATURE_INVENTORY.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/FEATURE_INVENTORY.md)
- [NEW_ARCHITECTURE.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/NEW_ARCHITECTURE.md)
- [MIGRATION_PLAN.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/MIGRATION_PLAN.md)
- [SECURITY_CHECKLIST.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/SECURITY_CHECKLIST.md)

The old project is used **strictly as a functional reference** for domain concepts (organizations, departments, multi-stage workflows, approval-gated stage transitions, task blockers, and audit logs). No insecure auth code, mock data (`mockData.ts`), or broken API patterns will be copied.

### Core Business Capabilities (17 Modules)
1. Authentication & Organization Registration (org creation + invite-only join)
2. Role-Based Dashboards (Admin, Manager, Employee)
3. User Management (invite, role/department assignment, activation/deactivation)
4. Workforce Management (team availability, live task load, department roster)
5. Department Management (CRUD, department manager assignment)
6. Project Management (CRUD, project-to-task linkage, progress tracking)
7. Workflow Management (multi-stage templates, ordering, approval gates)
8. Task Management (CRUD, stage transitions, time tracking, file attachments)
9. Issues & Blockers (report blocker, auto-block task, resolve & unblock)
10. Approval Management (pending queue, approve/reject gated transitions)
11. Attendance Check-In / Check-Out (timezone-aware sessions, actual hours)
12. Notifications (persistent DB records, read/unread, push delivery pipeline)
13. Analytics & Reports (real MySQL aggregations by role/org/department)
14. Calendar (derived from task due dates, project deadlines, and approvals)
15. Audit Logs (immutable activity & admin action trail)
16. User & Organization Settings (profile, preferences, org configuration)
17. Password Reset & Session Management (hashed reset tokens, active session revocation)

---

## 2. Final Technology Architecture

| Layer | Technology | Purpose & Rationale |
| :--- | :--- | :--- |
| **Frontend UI** | React 19 + TypeScript + Vite 8 + Tailwind CSS | Preserves existing `Workforce-Mobile-App` scaffold; mobile-first responsive UI. |
| **Server State** | TanStack Query (`@tanstack/react-query`) | Caching, pull-to-refresh, optimistic updates, automatic invalidation, zero mock data. |
| **Routing** | React Router (`react-router-dom`) | Role-guarded routes + mobile bottom-tab & drawer navigation. |
| **Mobile Runtime** | Capacitor (Android) | Wraps Vite build into native Android APK/AAB; provides native Status Bar, Back Button, Push Notifications, and Android Keystore secure storage. |
| **Backend API** | Node.js + Express.js + TypeScript | Modular REST API with strict middleware pipeline. |
| **Validation** | Zod | Strict request (`body`, `query`, `params`) and startup `env` validation. |
| **ORM & Database** | Prisma ORM + MySQL 8.x | Strongly typed relational schema, migrations, transactions, and composite indexes. |
| **Security Middleware** | `helmet`, `cors`, `express-rate-limit`, `bcryptjs` | Security headers, origin allowlist, brute-force protection, salted password hashing. |
| **Testing** | Vitest + Supertest (Backend), Vitest + React Testing Library (Frontend) | Automated unit, integration, RBAC, and cross-tenant isolation tests. |

### Architectural Corrections Over Old Project
- **No Mock Data:** Every screen, KPI, badge, and notification reads from MySQL via REST APIs.
- **Strict Tenant Isolation:** Every org-owned query/mutation enforces `organizationId = req.user.organizationId`.
- **No Demo Bypass:** No pre-filled passwords, no `switchDemoRole`, no `demo-jwt-token-2026`.
- **Android Keystore Token Storage:** Capacitor `Preferences` is unencrypted SharedPreferences; tokens on Android must use an Android Keystore-backed secure storage plugin (e.g., `@aparajita/capacitor-secure-storage`).
- **Explicit API Base URL:** Mobile WebView cannot use relative `/api`; uses `VITE_API_BASE_URL` over HTTPS in production.

---

## 3. Final Repository Folder Structure

Preserving the existing root Vite + React + TypeScript scaffold in `Workforce-Mobile-App/`:

```text
Workforce-Mobile-App/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma
│   │   ├── migrations/
│   │   └── seed.ts                  # CLI-only dev seed (never imported in server startup)
│   ├── src/
│   │   ├── config/
│   │   │   ├── env.ts               # Zod-validated env (fails fast on missing/weak secrets)
│   │   │   ├── cors.ts              # Origin allowlist (Capacitor + Web)
│   │   │   └── prisma.ts            # PrismaClient singleton
│   │   ├── middleware/
│   │   │   ├── authenticate.ts      # Verifies access JWT + checks user.isActive
│   │   │   ├── authorize.ts         # Role & permission guards
│   │   │   ├── validate.ts          # Zod schema validation for body/query/params
│   │   │   ├── rateLimiter.ts       # Auth & general API rate limiters
│   │   │   ├── upload.ts            # Multer memory/temp upload with size & MIME/magic-byte check
│   │   │   └── errorHandler.ts      # Safe error serializer (no stack/SQL leaks in prod)
│   │   ├── modules/
│   │   │   ├── auth/                # register-org, accept-invite, login, refresh, logout, forgot/reset-password
│   │   │   ├── users/               # list, get, invite, update role/dept, deactivate (revokes sessions)
│   │   │   ├── departments/         # CRUD departments, assign manager
│   │   │   ├── projects/            # CRUD projects, team members
│   │   │   ├── workflows/           # CRUD workflows & stages, reorder stages
│   │   │   ├── tasks/               # CRUD tasks, stage transitions, attachments, time logs
│   │   │   ├── issues/              # report blocker, list blockers, resolve/unblock
│   │   │   ├── approvals/           # pending queue, approve/reject with concurrency guard
│   │   │   ├── attendance/          # check-in, check-out, history, hours calculation
│   │   │   ├── notifications/       # list, mark read, push dispatch worker/service
│   │   │   ├── analytics/           # role-scoped KPIs & chart aggregations
│   │   │   ├── calendar/            # unified schedule feed (tasks, projects, approvals)
│   │   │   ├── audit/               # task activity logs + admin/security audit logs
│   │   │   └── settings/            # user preferences, org settings, active sessions
│   │   ├── utils/
│   │   │   ├── crypto.ts            # SHA-256 token hashing, timing-safe comparisons
│   │   │   └── auditLogger.ts       # Transactional audit log helper
│   │   ├── app.ts                   # Express app setup (exported for Supertest)
│   │   └── server.ts                # HTTP server entrypoint
│   ├── tests/
│   │   ├── security/                # Cross-tenant IDOR, RBAC, token reuse, bypass tests
│   │   └── integration/             # End-to-end API + Prisma transaction tests
│   ├── .env.example
│   ├── package.json
│   └── tsconfig.json
├── src/                             # Existing Vite + React + TS frontend root
│   ├── app/
│   │   ├── App.tsx
│   │   ├── router.tsx
│   │   └── providers.tsx            # QueryClientProvider, AuthProvider, ThemeProvider, ToastProvider
│   ├── components/
│   │   ├── layout/                  # MobileShell, BottomNav, TopBar, SlideDrawer
│   │   └── ui/                      # Touch-friendly primitives (Button, Card, Sheet, Badge, Input)
│   ├── features/
│   │   ├── auth/
│   │   ├── dashboard/               # Admin, Manager, Employee dashboards
│   │   ├── users/
│   │   ├── workforce/
│   │   ├── departments/
│   │   ├── projects/
│   │   ├── workflows/
│   │   ├── tasks/
│   │   ├── issues/
│   │   ├── approvals/
│   │   ├── attendance/
│   │   ├── notifications/
│   │   ├── analytics/
│   │   ├── calendar/
│   │   ├── audit/
│   │   └── settings/
│   ├── lib/
│   │   ├── apiClient.ts             # Axios/Fetch with single-flight refresh-token queue
│   │   ├── secureStorage.ts         # Keystore on Android, memory/session fallback on Web
│   │   └── capacitor.ts             # Status bar, back button, push registration
│   ├── types/
│   ├── index.css
│   └── main.tsx
├── android/                         # Generated later via `npx cap add android`
├── capacitor.config.ts
├── index.html
├── package.json
├── tsconfig.json
└── vite.config.ts
```

---

## 4. Database Model Plan & Relationships (MySQL + Prisma)

### Core Enums
- `UserRole`: `ADMIN | MANAGER | EMPLOYEE`
- `TaskPriority`: `LOW | MEDIUM | HIGH | URGENT`
- `TaskStatus`: `TODO | IN_PROGRESS | IN_REVIEW | APPROVED | COMPLETED | BLOCKED | CANCELLED`
- `IssuePriority`: `LOW | MEDIUM | HIGH | CRITICAL`
- `IssueStatus`: `OPEN | IN_PROGRESS | RESOLVED | CLOSED`
- `ApprovalStatus`: `PENDING | APPROVED | REJECTED`
- `ProjectStatus`: `PLANNING | ON_TRACK | AT_RISK | COMPLETED | ARCHIVED`
- `NotificationType`: `TASK_ASSIGNED | APPROVAL_REQUESTED | APPROVAL_ACTIONED | ISSUE_REPORTED | ISSUE_RESOLVED | SYSTEM`
- `AuditAction`: `USER_INVITED | USER_ROLE_CHANGED | USER_DEACTIVATED | ORG_SETTINGS_UPDATED | TASK_CREATED | STATUS_CHANGE | STAGE_TRANSITION | ASSIGNEE_CHANGED | PRIORITY_CHANGED | DETAILS_UPDATED | ISSUE_REPORTED | ISSUE_RESOLVED | APPROVAL_REQUESTED | APPROVAL_ACTIONED | ATTACHMENT_UPLOADED`

### Models & Relationships
1. **Organization** (`id`, `name`, `slug` [unique], `timezone` [default `'UTC'`], `logoUrl`, timestamps)
   - Has many: `Department`, `User`, `Invitation`, `Project`, `Workflow`, `Task`, `AttendanceSession`, `Notification`, `AuditLog`.
2. **Department** (`id`, `organizationId`, `name`, `code`, `managerId` nullable -> `User`)
   - Unique `[organizationId, name]`; index `[organizationId]`.
3. **User** (`id`, `organizationId`, `departmentId` nullable, `email` [unique], `passwordHash`, `firstName`, `lastName`, `avatarUrl`, `role` (`UserRole`), `timezone`, `isActive` [default `true`], `tokenVersion` [default `0`], timestamps)
   - Single authoritative `role` enum (removes old `Role` table + `roleEnum` duplication).
   - Index `[organizationId, role]`, `[organizationId, isActive]`.
4. **RefreshToken** (`id`, `userId`, `organizationId`, `tokenHash` [unique], `familyId`, `deviceInfo`, `expiresAt`, `revokedAt`, `replacedByTokenId`, `createdAt`)
   - Supports rotation, reuse detection (revoking entire `familyId` on reuse), and logout/deactivation revocation.
5. **PasswordResetToken** (`id`, `userId`, `tokenHash` [unique], `expiresAt`, `usedAt`, `createdAt`)
6. **Invitation** (`id`, `organizationId`, `email`, `role` (`UserRole`), `departmentId` nullable, `invitedById`, `tokenHash` [unique], `expiresAt`, `acceptedAt`, `createdAt`)
   - Unique/index `[organizationId, email]`.
7. **Project** (`id`, `organizationId`, `departmentId` nullable, `managerId` nullable, `name`, `description`, `status` (`ProjectStatus`), `startDate`, `deadline`, timestamps)
   - Index `[organizationId, status]`.
8. **Workflow** & **WorkflowStage**
   - `Workflow`: `id`, `organizationId`, `departmentId` nullable, `name`, `description`, `isActive`, `isTemplate`.
   - `WorkflowStage`: `id`, `workflowId`, `name`, `orderIndex`, `color`, `isInitial`, `isFinal`, `requiresApproval`. Unique `[workflowId, orderIndex]`.
9. **Task** (`id`, `organizationId`, `projectId` nullable, `workflowId`, `currentStageId`, `assigneeId` nullable, `creatorId`, `title`, `description`, `priority`, `status`, `dueDate`, `estimatedHours`, `actualHours`, `version` [optimistic concurrency], timestamps)
   - Indexes: `[organizationId, status]`, `[organizationId, assigneeId]`, `[organizationId, dueDate]`.
10. **TaskAttachment** (`id`, `organizationId`, `taskId`, `uploadedById`, `originalName`, `storageKey`, `mimeType`, `sizeBytes`, `createdAt`)
11. **Issue** (`id`, `organizationId`, `taskId`, `reporterId`, `resolverId` nullable, `title`, `description`, `priority`, `status`, `resolutionDetails`, `reportedAt`, `resolvedAt`)
    - Note: Explicit `organizationId` on `Issue` and `Approval` for direct tenant-scoped queries.
12. **Approval** (`id`, `organizationId`, `taskId`, `stageId`, `requesterId`, `approverId` nullable, `status`, `comments`, `requestedAt`, `actionedAt`)
    - Index `[organizationId, status]`.
13. **AttendanceSession** (`id`, `organizationId`, `userId`, `checkInAt` [UTC], `checkOutAt` [UTC nullable], `durationMinutes` [computed on check-out], `timezone`, `notes`, `createdAt`)
    - Index `[organizationId, userId, checkInAt]`.
14. **Notification** (`id`, `organizationId`, `userId`, `type`, `title`, `message`, `entityType`, `entityId`, `isRead`, `readAt`, `pushStatus` [`PENDING | SENT | FAILED | SKIPPED`], `createdAt`)
    - Index `[userId, isRead, createdAt]`.
15. **PushDeviceToken** (`id`, `userId`, `organizationId`, `platform` [`android | web`], `token`, `updatedAt`)
16. **AuditLog** (`id`, `organizationId`, `actorId`, `entityType`, `entityId`, `action` (`AuditAction`), `previousState` [JSON/Text], `newState` [JSON/Text], `remarks`, `ipAddress`, `createdAt`)
    - Index `[organizationId, createdAt]`, `[entityType, entityId]`.
17. **UserPreference** (`userId` [PK], `emailNotifications`, `pushNotifications`, `theme`, `updatedAt`)

### Concurrency & Transaction Rules
- **Optimistic Locking on Tasks:** `Task.version` incremented on updates inside `prisma.$transaction`; conflicting concurrent updates return `409 Conflict`.
- **Approval Locking:** `processApproval` runs in `prisma.$transaction` using `updateMany` with `where: { id, organizationId, status: 'PENDING' }` so two managers cannot approve/reject the same request concurrently.
- **Attendance Guard:** `checkIn` checks inside `prisma.$transaction` for any open session (`checkOutAt: null`) for `userId` and rejects duplicates (`409 Conflict`); `checkOut` rejects if no open session exists (`400 Bad Request`) or `checkOutAt < checkInAt`.

---

## 5. Authentication & Authorization Design

### Secret & Token Configuration
- `JWT_ACCESS_SECRET` & `JWT_REFRESH_SECRET`: Required env vars, minimum 32 characters each, validated at startup by `env.ts` (app exits immediately if missing or weak).
- **Access Token:** Short-lived JWT (e.g., `15m`), signed with `JWT_ACCESS_SECRET`, payload: `{ sub: userId, orgId: organizationId, role, tokenVersion }`.
- **Refresh Token:** Opaque cryptographically random 64-byte token, stored as **SHA-256 hash** in `RefreshToken` table (`7d` or `30d` TTL).

### Flows
1. **Organization Registration (`POST /api/auth/register-org`):**
   - Public endpoint; creates a **new** `Organization` + initial `ADMIN` `User` inside a single `prisma.$transaction`.
   - Cannot join an existing organization.
2. **Invitation-Only Join (`POST /api/users/invite` -> `POST /api/auth/accept-invite`):**
   - Only `ADMIN` (or `MANAGER` for `EMPLOYEE` if permitted) can invite users to their `organizationId`.
   - Generates random invite token, stores SHA-256 hash in `Invitation` with expiry (48h).
   - `accept-invite` validates token, creates user with the invited `role` and `organizationId`, marks invite accepted.
3. **Login (`POST /api/auth/login`):**
   - Rate-limited; verifies email, `isActive === true`, and `bcryptjs` hash. Issues access + refresh token pair.
4. **Refresh Rotation & Reuse Detection (`POST /api/auth/refresh`):**
   - Looks up `SHA-256(refreshToken)`.
   - If token is already `revokedAt !== null` (reuse detected!), **immediately revokes all tokens in that `familyId`** and returns `401`.
   - Otherwise, marks old token revoked (`replacedByTokenId`) and issues new access + refresh token pair in a transaction.
5. **Logout & Account Deactivation:**
   - `POST /api/auth/logout` revokes the current refresh token family.
   - Admin deactivating a user (`isActive = false`) or changing role increments `user.tokenVersion` and revokes all `RefreshToken` rows for that user in a transaction. `authenticate` middleware checks `user.isActive` and `user.tokenVersion === payload.tokenVersion`.
6. **Password Reset (`POST /api/auth/forgot-password` & `POST /api/auth/reset-password`):**
   - Always returns generic `200` message on `forgot-password` (prevents email enumeration).
   - Stores SHA-256 hashed single-use token (15–30 min expiry). `reset-password` hashes new password, marks token used, and revokes all active refresh tokens.

### Multi-Tenant & RBAC Matrix
Every route (except public auth) runs `authenticate` -> `authorizeRoles(...)` -> service-layer `organizationId` + ownership check:
- **ADMIN:** Full org-scoped access to Users, Departments, Projects, Workflows, Tasks, Issues, Approvals, Analytics, Audit Logs, Org Settings.
- **MANAGER:** Read org users/departments; manage assigned/department Projects, Workflows, Tasks, Approvals, Issues; view team Attendance & Analytics.
- **EMPLOYEE:** Read/update only tasks assigned to or created by them; **cannot** modify `assigneeId`, `priority`, `workflowId`, or set `status: 'COMPLETED'` directly when target stage has `requiresApproval: true`; can report issues, request stage transitions, manage own `AttendanceSession`, and read own `Notification`s.

---

## 6. Complete API Module Plan

Base path: `/api/v1` (all protected routes require `Authorization: Bearer <accessToken>`).

| Module | Endpoints | Key Security & Business Rules |
| :--- | :--- | :--- |
| **auth** | `POST /register-org`, `POST /accept-invite`, `POST /login`, `POST /refresh`, `POST /logout`, `POST /forgot-password`, `POST /reset-password`, `GET /me` | Rate-limited; Zod validated; rotation + reuse detection. |
| **users** | `GET /`, `GET /:id`, `POST /invite`, `PUT /:id`, `PATCH /:id/status` | Org-scoped; `ADMIN` only for invite/role/status; deactivation revokes sessions. |
| **departments** | `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id` | Org-scoped; `ADMIN` for write/delete. |
| **projects** | `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id` | Org-scoped; `ADMIN`/`MANAGER` for write. |
| **workflows** | `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `PUT /:id/stages/reorder`, `DELETE /:id` | Org-scoped; `ADMIN`/`MANAGER` for write; soft-deactivate if tasks exist. |
| **tasks** | `GET /`, `GET /:id`, `POST /`, `PUT /:id`, `DELETE /:id`, `POST /:id/attachments`, `GET /:id/attachments/:attId` | Org-scoped; `AND`-composed search+ownership filter; field-level RBAC for `EMPLOYEE`; file download authorized by org/task access. |
| **issues** | `GET /`, `POST /tasks/:taskId/issues`, `PUT /:id/resolve` | Org-scoped; transactional issue creation + task `BLOCKED` status + notification + audit log. |
| **approvals** | `GET /`, `PUT /:id/decision` | Org-scoped; `ADMIN`/`MANAGER` only; transactional `PENDING` check + stage transition + notification + audit log. |
| **attendance** | `GET /today`, `GET /history`, `POST /check-in`, `POST /check-out` | User & org-scoped; duplicate check-in / invalid check-out blocked; UTC timestamps + org/user timezone metadata; server-computed `durationMinutes`. |
| **notifications** | `GET /`, `PATCH /:id/read`, `PATCH /read-all`, `POST /push-token` | User & org-scoped; persistent MySQL records; async push worker/dispatcher. |
| **analytics** | `GET /dashboard`, `GET /reports` | Role-scoped real SQL/Prisma aggregations (no mock numbers). |
| **calendar** | `GET /events` | Aggregates tasks (`dueDate`), projects (`deadline`), and pending approvals by date range. |
| **audit** | `GET /` | Org-scoped; `ADMIN`/`MANAGER` (or task-level for assigned `EMPLOYEE`); paginated. |
| **settings** | `GET /profile`, `PUT /profile`, `PUT /password`, `GET /org`, `PUT /org` | `PUT /org` restricted to `ADMIN`; password change revokes other sessions. |

### File Upload Security (`tasks/:id/attachments`)
- Allowed MIME types & extensions allowlist: `image/jpeg`, `image/png`, `application/pdf`, `text/plain` (verified via magic bytes, not just filename).
- Max file size: **5 MB** per file (enforced in Multer + reverse proxy).
- Stored outside web root (private object storage or private directory with randomized UUID `storageKey`, never public static serving).
- Download endpoint (`GET /tasks/:id/attachments/:attId`) verifies JWT + `organizationId` + task access before streaming with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

---

## 7. Frontend Feature Structure

- **Preserved Scaffold:** `index.html`, `vite.config.ts`, `tsconfig.json`, `src/main.tsx`, `src/index.css`.
- **Mobile-First Layout (`MobileShell`):**
  - Top bar: Page title, org badge, notification bell (live unread count), quick search.
  - Bottom Navigation (4–5 tabs tailored by role, e.g., `Dashboard`, `Tasks`, `Attendance`/`Approvals`, `Notifications`, `More`).
  - Slide-over drawer for secondary modules (`Workforce`, `Departments`, `Projects`, `Workflows`, `Issues`, `Calendar`, `Analytics`, `Audit Logs`, `Settings`).
- **API Client (`src/lib/apiClient.ts`):**
  - Base URL from `import.meta.env.VITE_API_BASE_URL`.
  - Attaches `Authorization: Bearer <accessToken>` in memory.
  - Single-flight refresh interceptor: queues concurrent `401` requests while calling `/auth/refresh` once; logs out cleanly if refresh fails.
- **Zero Mock Data:** Every feature folder (`src/features/*`) contains its own TanStack Query hooks (`useTasks`, `useApprovals`, etc.), Zod form schemas, and mobile-responsive views.

---

## 8. Android & Capacitor Strategy

1. **Capacitor Config (`capacitor.config.ts`):**
   - `appId`: `com.workforce.mobile` (or organization-specific reverse domain).
   - `appName`: `WorkFlow Pro`.
   - `webDir`: `dist`.
   - Production `server.androidScheme`: `'https'` (no `cleartext: true` in release).
2. **Secure Token Storage:**
   - **Never** use `@capacitor/preferences` for refresh/access tokens (it uses unencrypted `SharedPreferences` on Android).
   - Use an Android Keystore-backed plugin (e.g., `@aparajita/capacitor-secure-storage`) on native Android; keep access token in memory and refresh token in Keystore on native.
3. **Native UX Integrations:**
   - `@capacitor/app`: Intercept Android hardware back button to navigate router history or prompt exit on root tab.
   - `@capacitor/status-bar` & safe-area CSS (`env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`).
   - `@capacitor/push-notifications`: Register FCM device token via `POST /api/v1/notifications/push-token` and handle foreground/tap deep links.
4. **Push Notification Delivery Pipeline:**
   - Domain events (task assigned, approval requested/actioned, issue reported/resolved) insert a `Notification` row inside the business transaction, then trigger an async/background push dispatcher (e.g., `firebase-admin` FCM) that updates `pushStatus` (`SENT`/`FAILED`) with retry, without rolling back the business transaction if FCM is temporarily unavailable.

---

## 9. Security Checklist

All items from [SECURITY_CHECKLIST.md](file:///c:/Users/Dhikshanya/OneDrive/Desktop/Workforce-Mobile-App/SECURITY_CHECKLIST.md) apply, plus:
- [ ] `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET` >= 32 chars, env-only.
- [ ] Refresh-token rotation with `familyId` reuse detection and DB hash storage.
- [ ] Account deactivation increments `tokenVersion` and revokes all refresh tokens.
- [ ] Every org-owned query/mutation filters by `organizationId` from verified JWT.
- [ ] `Task.version` optimistic locking + `Approval` `PENDING` atomic update prevent race conditions.
- [ ] Attendance prevents duplicate check-ins and invalid check-outs.
- [ ] File uploads validate size (<= 5 MB), magic-byte MIME type, and authorize downloads.
- [ ] Android Keystore-backed token storage; no `usesCleartextTraffic` in release; no secrets in `VITE_*`.

---

## 10. Automated Testing Strategy

- **Backend Unit & Integration Tests (`Vitest` + `Supertest`):**
  - Run against a dedicated test MySQL database (migrated cleanly before test suite).
  - **Mandatory Security Test Cases:**
    1. Cross-organization IDOR tests (Org A user attempting `GET/PUT/DELETE` on Org B users, departments, projects, workflows, tasks, issues, approvals, attachments -> must return `403`/`404`).
    2. RBAC tests (`EMPLOYEE` attempting admin/manager routes, `EMPLOYEE` attempting to set `status: 'COMPLETED'` to bypass `requiresApproval` stage, `EMPLOYEE` searching tasks with `?search=` must still only see own tasks).
    3. Auth lifecycle tests (public org registration vs invite-only join, refresh token rotation, refresh token reuse revoking token family, deactivated user immediately rejected, expired/reused password reset token rejected).
    4. Concurrency & transaction tests (parallel `processApproval` calls—only one succeeds, second returns `409`; duplicate `checkIn` returns `409`; `reportIssue` atomically sets task `BLOCKED`).
    5. File upload tests (oversized file rejected, disallowed MIME/magic-byte rejected, cross-org download rejected).
- **Frontend Tests (`Vitest` + `React Testing Library`):**
  - Auth guard & role-based navigation rendering.
  - Form validation (Zod) and API error state handling (no silent offline fallback).

---

## 11. Production Deployment Strategy

1. **Backend Hosting:**
   - Containerized Node.js (Docker) on a managed platform (e.g., Cloud Run, Railway, Render, or AWS ECS/EC2 behind Nginx/ALB) with TLS termination (HTTPS enforced).
   - Process health check at `GET /health` (verifying DB connectivity).
   - Background worker / async queue for push notification delivery and email sending.
2. **MySQL Production Hosting:**
   - Managed MySQL 8.x (e.g., Cloud SQL, AWS RDS, PlanetScale/Aiven) with private networking/SSL required, automated daily backups, and point-in-time recovery.
   - **Backup & Restore Verification:** Automated backup schedule + documented quarterly restore drill to a staging DB to verify integrity.
3. **Environment Variables & Secrets:**
   - Backend secrets (`DATABASE_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `SMTP_*`, `FCM_SERVICE_ACCOUNT`) stored in platform Secret Manager—never committed to git.
   - Frontend `VITE_*` contains **only** public config (`VITE_API_BASE_URL=https://api.yourdomain.com/api/v1`). Never place DB URLs or JWT secrets in `VITE_*`.
4. **Database Migration Procedure:**
   - Run `npx prisma migrate deploy` as a pre-deploy/release step before starting new backend instances; never run `prisma migrate dev` or `seed.ts` in production.

---

## 12. Phase-by-Phase Development Roadmap

### Phase 1: Repository Preparation & Backend Foundation
- **Tasks:** Create `backend/` TypeScript project, configure `tsconfig.json`, `eslint`/`oxlint`, Express `app.ts`/`server.ts`, `helmet`, `cors` allowlist, `errorHandler`, and `/health` endpoint.
- **Files/Folders:** `backend/package.json`, `backend/tsconfig.json`, `backend/src/app.ts`, `backend/src/server.ts`, `backend/src/config/cors.ts`, `backend/src/middleware/errorHandler.ts`.
- **Expected Outcome:** Clean TypeScript Express server booting with security headers and health check.
- **Dependencies:** Node.js LTS, MySQL 8.x local instance.
- **Security Requirements:** No wildcard CORS with credentials; no stack traces in production error responses.
- **Testing Requirements:** Supertest smoke test on `GET /health`.
- **Completion Criteria:** `backend` builds with `tsc` cleanly and `/health` test passes.

### Phase 2: Database Schema, Prisma Migrations & Environment Configuration
- **Tasks:** Implement `env.ts` (Zod validation), `prisma/schema.prisma` (all 17 models, enums, FKs, composite indexes), initial Prisma migration, and CLI-only `prisma/seed.ts`.
- **Files/Folders:** `backend/src/config/env.ts`, `backend/src/config/prisma.ts`, `backend/prisma/schema.prisma`, `backend/prisma/migrations/`, `backend/prisma/seed.ts`, `backend/.env.example`.
- **Expected Outcome:** Normalized MySQL schema applied via `prisma migrate dev`; fail-fast env loader.
- **Dependencies:** Phase 1.
- **Security Requirements:** Startup fails if `JWT_ACCESS_SECRET` or `JWT_REFRESH_SECRET` < 32 chars; `seed.ts` is CLI-only and never imported in `server.ts`.
- **Testing Requirements:** Migration applies cleanly on empty MySQL test DB; seed script runs idempotently.
- **Completion Criteria:** `prisma migrate deploy` succeeds on fresh test DB and `env.ts` unit tests pass.

### Phase 3: Authentication, Session Management & Security Middleware
- **Tasks:** Implement `validate.ts`, `rateLimiter.ts`, `authenticate.ts`, `authorize.ts`, `crypto.ts`, and `modules/auth/` (`register-org`, `accept-invite`, `login`, `refresh` with rotation & reuse detection, `logout`, `forgot-password`, `reset-password`, `me`).
- **Files/Folders:** `backend/src/middleware/*`, `backend/src/utils/crypto.ts`, `backend/src/modules/auth/*`.
- **Expected Outcome:** Complete, hardened auth & session lifecycle.
- **Dependencies:** Phase 2.
- **Security Requirements:** Hashed refresh/reset/invite tokens, reuse detection revoking token family, `tokenVersion` + `isActive` check on every request, rate limiting on auth routes.
- **Testing Requirements:** Integration tests for org registration, invite flow, login, token rotation, reuse detection, password reset, and deactivation.
- **Completion Criteria:** All auth security tests pass.

### Phase 4: Core Backend APIs with RBAC & Organization Isolation
- **Tasks:** Implement all remaining backend modules (`users`, `departments`, `projects`, `workflows`, `tasks` + `upload.ts`, `issues`, `approvals`, `attendance`, `notifications`, `analytics`, `calendar`, `audit`, `settings`) with Zod schemas, `organizationId` scoping, `prisma.$transaction`, and `auditLogger.ts`.
- **Files/Folders:** `backend/src/modules/*`, `backend/src/middleware/upload.ts`, `backend/src/utils/auditLogger.ts`.
- **Expected Outcome:** All 17 feature APIs operational with real MySQL persistence.
- **Dependencies:** Phase 3.
- **Security Requirements:** Strict `organizationId` on every query; field-level RBAC on tasks; no stage/approval bypass; optimistic locking; file upload MIME/size/auth checks.
- **Testing Requirements:** Unit tests for attendance duration/timezone logic and task state-machine guards.
- **Completion Criteria:** All endpoints implemented, `tsc` passes, Swagger/API contract documented.

### Phase 5: Backend Integration & Automated Security Tests
- **Tasks:** Build comprehensive Supertest suite covering cross-tenant IDOR, RBAC matrix, concurrent approval/task updates, duplicate check-in/out, file upload security, and notification creation.
- **Files/Folders:** `backend/tests/security/*`, `backend/tests/integration/*`.
- **Expected Outcome:** Automated verification gate for backend correctness and security.
- **Dependencies:** Phase 4.
- **Security Requirements:** Every finding from `OLD_PROJECT_AUDIT.md` has a regression test proving it cannot recur.
- **Testing Requirements:** Full Vitest + Supertest suite passes against test MySQL DB.
- **Completion Criteria:** 100% pass rate on security and integration test suites.

### Phase 6: React Frontend Foundation, API Client & Authentication UI
- **Tasks:** Configure Tailwind CSS, TanStack Query, React Router, `apiClient.ts` (single-flight refresh queue), `secureStorage.ts`, and Auth UI (`Login`, `Register Organization`, `Accept Invite`, `Forgot/Reset Password`).
- **Files/Folders:** `src/app/*`, `src/lib/*`, `src/features/auth/*`, `src/types/*`.
- **Expected Outcome:** Working auth flows connected to real backend APIs; existing Vite scaffold preserved.
- **Dependencies:** Phase 3.
- **Security Requirements:** Zero demo credentials, zero offline auth fallback, zero `VITE_*` secrets.
- **Testing Requirements:** React Testing Library tests for login/register validation and 401 refresh behavior.
- **Completion Criteria:** Users can register an org, accept invites, log in, refresh sessions, and reset passwords against live backend.

### Phase 7: Mobile-First Navigation & Role-Based Dashboards
- **Tasks:** Build `MobileShell` (BottomNav, TopBar, SlideDrawer, safe-area support), `ProtectedRoute` with `allowedRoles`, and real data-driven `AdminDashboard`, `ManagerDashboard`, and `EmployeeDashboard` backed by `/api/v1/analytics/dashboard`.
- **Files/Folders:** `src/components/layout/*`, `src/components/ui/*`, `src/features/dashboard/*`.
- **Expected Outcome:** Responsive mobile-first navigation and live KPI dashboards.
- **Dependencies:** Phase 4, Phase 6.
- **Security Requirements:** Route-level role guards matching backend RBAC; no hardcoded KPI numbers.
- **Testing Requirements:** Component tests for role-based navigation and dashboard loading/error states.
- **Completion Criteria:** All 3 role dashboards render live MySQL metrics cleanly on mobile and desktop viewports.

### Phase 8: Implement All Application Features One by One
- **Tasks:** Incrementally build and wire each remaining feature module: Users, Workforce, Departments, Projects, Workflows, Tasks (including attachments), Issues/Blockers, Approvals, Attendance Check-In/Out, Notifications, Analytics, Calendar, Audit Logs, Settings.
- **Files/Folders:** `src/features/*` (one module at a time).
- **Expected Outcome:** Complete feature parity with real backend persistence and zero mock data.
- **Dependencies:** Phase 7.
- **Security Requirements:** Each UI action respects role permissions and handles 403/409 conflicts gracefully.
- **Testing Requirements:** Component/integration tests per feature module as it is completed.
- **Completion Criteria:** Every route in `router.tsx` is backed by real APIs and verified.

### Phase 9: Frontend/Backend Integration & Complete Application Testing
- **Tasks:** End-to-end verification of all 17 features across Admin, Manager, and Employee workflows; verify push/notification triggers, attendance timezone edge cases, file uploads, and responsive layouts.
- **Files/Folders:** `src/**`, `backend/**`.
- **Expected Outcome:** Production-ready full-stack web application.
- **Dependencies:** Phase 8.
- **Security Requirements:** Full pass against `SECURITY_CHECKLIST.md`.
- **Testing Requirements:** All backend and frontend test suites pass; production `vite build` succeeds with zero TypeScript/lint errors.
- **Completion Criteria:** Zero known P0/P1 bugs; full checklist sign-off.

### Phase 10: Capacitor Configuration & Android Integration
- **Tasks:** Install/configure Capacitor (`capacitor.config.ts`), `npx cap add android`, integrate Android Keystore secure storage plugin, hardware back-button handler, status bar, safe-area insets, and FCM push notification registration.
- **Files/Folders:** `capacitor.config.ts`, `android/`, `src/lib/capacitor.ts`, `src/lib/secureStorage.ts`.
- **Expected Outcome:** Android Studio project syncing cleanly with `dist/`.
- **Dependencies:** Phase 9, Android Studio & Android SDK.
- **Security Requirements:** Keystore-backed token storage; no `usesCleartextTraffic="true"` in release manifest.
- **Testing Requirements:** Test on Android Emulator (API 33+) verifying login persistence across app kill/relaunch, back button, and file upload.
- **Completion Criteria:** Debug APK runs end-to-end against backend without WebView/CORS errors.

### Phase 11: Backend Production Deployment, HTTPS & Android Device Testing
- **Tasks:** Provision production MySQL 8.x and Node.js host with HTTPS/TLS, run `prisma migrate deploy`, configure secret manager & backup schedule, perform backup/restore drill, and test physical Android device against HTTPS production/staging API.
- **Files/Folders:** Deployment configs (`Dockerfile`, CI/CD workflows), `backend/.env.example`.
- **Expected Outcome:** Live HTTPS backend + verified physical Android device testing.
- **Dependencies:** Phase 10.
- **Security Requirements:** HTTPS enforced, production CORS allowlist verified, backup restore tested.
- **Testing Requirements:** Smoke tests on live HTTPS API + physical Android device E2E walkthrough (login, check-in/out, task transition, approval, push notification).
- **Completion Criteria:** Production API healthy; physical device test pass signed off.

### Phase 12: Final APK & AAB Release Builds
- **Tasks:** Configure Android signing keystore (stored securely outside repo), bump `versionCode`/`versionName`, build release `vite build` -> `npx cap sync android`, generate signed release `.apk` and `.aab`, and verify release build on device.
- **Files/Folders:** `android/app/build.gradle` (signing config via env/keystore properties, never committed secrets).
- **Expected Outcome:** Signed release APK (sideloading/QA) and AAB (Google Play Store).
- **Dependencies:** Phase 11.
- **Security Requirements:** Release signing keystore & passwords excluded from git; ProGuard/R8 minification verified; debug flags disabled.
- **Testing Requirements:** Install and smoke-test signed release APK on physical Android device.
- **Completion Criteria:** Signed APK and AAB generated, verified, and archived for release.

---

## 13. APK / AAB Build & Verification Procedure

1. **Pre-Build Checks:**
   - Verify `VITE_API_BASE_URL` points to the HTTPS production API.
   - Run `npm run lint`, frontend tests, and `npm run build` to produce `dist/`.
2. **Sync to Android:**
   - Run `npx cap sync android` to copy `dist/` and update native plugins.
3. **Build Signed Release Artifacts (via Android Studio or Gradle):**
   - APK: `cd android && ./gradlew assembleRelease` -> `android/app/build/outputs/apk/release/app-release.apk`
   - AAB: `cd android && ./gradlew bundleRelease` -> `android/app/build/outputs/bundle/release/app-release.aab`
4. **Verification:**
   - Verify signature with `apksigner verify` / `jarsigner`.
   - Install release APK on a physical Android device, confirm HTTPS API connectivity, Keystore token persistence across app restart, push notification receipt, and clean logout.

---

## 14. Known Risks & Unresolved Decisions

These architectural decisions must be confirmed before Phase 2/Phase 10 implementation begins:

| Decision / Risk | Options | Impact |
| :--- | :--- | :--- |
| **1. Production Hosting & MySQL Provider** | Cloud Run + Cloud SQL, AWS ECS + RDS, or Railway/Render + Managed MySQL | Determines CI/CD pipeline, secret manager, and VPC/SSL setup. |
| **2. Email Delivery Provider** | Resend, SendGrid, AWS SES, or SMTP | Required for `Invitation` emails and `PasswordResetToken` delivery. |
| **3. File Attachment Storage** | Private S3 / GCS bucket (recommended) vs local/attached disk | Attached disk does not scale across stateless containers; S3/GCS requires signed/proxied downloads. |
| **4. Push Notification Infrastructure** | Firebase Cloud Messaging (FCM) via `firebase-admin` + `@capacitor/push-notifications` | Requires Firebase project + `google-services.json` (Android) and service account key (backend). |
| **5. Android Keystore Plugin Selection** | `@aparajita/capacitor-secure-storage` vs `capacitor-secure-storage-plugin` | Must verify compatibility with the chosen Capacitor major version during Phase 10. |
| **6. React 19 + Vite 8 Compatibility** | Existing `Workforce-Mobile-App` uses React 19.3.1 & Vite 8.4.0 | Verify `@testing-library/react`, Recharts/charting library, and Capacitor plugin peer dependencies before Phase 6. |
