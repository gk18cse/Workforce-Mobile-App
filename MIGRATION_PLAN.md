# Migration Plan

**Source:** `workforce-activity-workflow-management-main` (Reference Only — Keep Untouched)  
**Target:** `Workforce-Mobile-App` (Clean Rebuild)

---

## 1. Strict Migration Rules

- **Do NOT copy** `node_modules/`, `dist/`, `.env*`, `.mysql-data/`, or `scripts/dev.js`.
- **Do NOT copy** `mockData.ts`, `authController.ts`, `authMiddleware.ts`, or `LoginPage.tsx` auth fallback logic.
- **Reuse only** validated business concepts, domain enums, and UI design inspiration—rebuild code cleanly to match the new architecture.

---

## 2. Feature-by-Feature Classification

| Old Feature | Classification | Rationale & Action |
| :--- | :--- | :--- |
| **Login & Registration** | **REBUILD FROM SCRATCH** | Old code has public `ADMIN` signup, hardcoded JWT fallback, demo credentials, and offline auth bypass. Rebuild with org-creation vs invite-only signup, Zod validation, refresh tokens, and real forgot/reset password. |
| **Role-Based Dashboards (Admin / Manager / Employee)** | **REBUILD FROM SCRATCH** | Old dashboards are 100% mock data (and 3 of them are dead code). Build mobile-first role dashboards powered by `/api/analytics/dashboard`. |
| **User Management** | **IMPROVE** | Backend `GET/PUT /users` exists but lacks org-scoping on `ById` and has no invite/create flow. Frontend used mock data. Rebuild frontend + secure/extend backend. |
| **Workforce Management** | **IMPROVE** | Merge with real `User` + `Department` + `AttendanceSession` + live task counts (`/api/users` + workload metrics) instead of fake `mockData.ts` fields. |
| **Task Management** | **IMPROVE** | Reuse domain concept (workflows, stages, priority, status, dueDate, hours). Rebuild backend with strict RBAC/org-scoping/Zod/transactions and rebuild mobile-first UI wired to real API. |
| **Workflow Management** | **IMPROVE** | Reuse `Workflow` + `WorkflowStage` (`orderIndex`, `isInitial`, `isFinal`, `requiresApproval`). Add stage update/reorder endpoints and wire frontend to real API. |
| **Issues & Approvals** | **IMPROVE** | Reuse blocker-auto-blocks-task and approval-gated-stage business rules. Fix missing transactions, missing `PENDING` check, missing org-scoping, and build dedicated Approvals & Issues screens. |
| **Audit Logs** | **IMPROVE** | Reuse `TaskActivityLog` concept (`actor`, `action`, `previousState`, `newState`, `remarks`). Add dedicated `GET /api/audit-logs` endpoint and fix frontend contract. |
| **Departments** | **IMPROVE** | Prisma model exists (`Department`), but API and real UI were missing. Build full `Department` CRUD + wire `DepartmentsPage`. |
| **Projects** | **REBUILD FROM SCRATCH** | Old project had only mock UI (`ProjectsPage.tsx`). Add `Project` model in Prisma, CRUD API, and link tasks to projects. |
| **Notifications** | **REBUILD FROM SCRATCH** | Old project had hardcoded arrays. Build `Notification` table, event triggers (assignment, approval, blocker), API, and real mobile UI. |
| **Activity Tracking (Check-In / Out)** | **REBUILD FROM SCRATCH** | Old `/activity` was a mock feed despite being labeled "Check-In / Out". Build real `AttendanceSession` check-in/check-out API + UI. |
| **Analytics** | **REBUILD FROM SCRATCH** | Old `AnalyticsPage` used `mockData.ts`. Build real SQL/Prisma aggregation endpoints. |
| **Calendar** | **REBUILD FROM SCRATCH** | Old `CalendarPage` used `mockData.ts`. Derive calendar events from real Task `dueDate`, Project `deadline`, and Approvals. |
| **Settings** | **REBUILD FROM SCRATCH** | Old `SettingsPage` had fake toast saves. Build real user profile, password change, notification preferences, and org settings APIs. |
| **Demo Persona Switcher & `switchDemoRole`** | **REMOVE** | Security risk and test-only artifact; must not exist in production app. |
| **Offline `demo-jwt-token-2026` Fallback** | **REMOVE** | Critical auth bypass; remove completely. |
| **`mockData.ts`** | **REMOVE** | Replace all usages with real API hooks; delete mock data entirely. |
| **Auto-Seeding on Server Boot (`seedInitialData` in `app.listen`)** | **REMOVE** | Move to standalone dev-only seed script (`prisma/seed.ts`). |
| **Capacitor Android Integration** | **NOT IMPLEMENTED** | New requirement: configure Capacitor, Android platform, mobile navigation, and secure token storage. |
| **Automated Test Suite** | **NOT IMPLEMENTED** | New requirement: add Vitest/Supertest backend tests and frontend component tests. |

---

## 3. Phased Implementation Roadmap

1. **Phase 1: Backend Foundation & Security**
   - Set up `backend/` TypeScript + Express + Prisma + MySQL, Zod `env.ts`, `helmet`, `cors`, `rateLimit`, `errorHandler`.
   - Implement hardened `auth` module (register org, invite user, login, refresh token, logout, password reset).
2. **Phase 2: Core Domain APIs**
   - Implement org-scoped `departments`, `users`, `projects`, `workflows`, `tasks`, `issues`, `approvals`, `audit-logs`, `activity` (check-in/out), `notifications`, `analytics`, and `settings` with transactions & RBAC.
   - Write integration tests for auth, RBAC, and tenant isolation.
3. **Phase 3: Mobile-First Frontend (`Workforce-Mobile-App`)**
   - Set up Tailwind CSS, React Router, TanStack Query, Capacitor, and Mobile Shell (bottom navigation + drawer).
   - Build Auth screens, Role Dashboards, Tasks, Workflows, Approvals, Issues, Workforce, Departments, Projects, Calendar, Notifications, Audit Logs, and Settings.
4. **Phase 4: Capacitor Android Build & Verification**
   - Configure `capacitor.config.ts`, `npx cap add android`, safe-area/back-button handling, and test APK on Android emulator/device against live backend.
