# Security Checklist for New Workforce Mobile App

Use this checklist as a mandatory gate before any release or Android build.

---

## 1. Authentication & Session Management
- [ ] **No Hardcoded Secrets:** `JWT_SECRET` and `JWT_REFRESH_SECRET` must be loaded from environment variables and fail fast at startup if missing or < 32 chars.
- [ ] **No Demo Credentials or Bypass:** No pre-filled passwords, no 1-click demo persona switchers, no `switchDemoRole`, and no offline `demo-jwt-token` fallback.
- [ ] **Secure Registration:** Public signup cannot assign `ADMIN` to an existing organization. Creating an `ADMIN` is only allowed when creating a brand-new organization; joining an existing organization requires a valid, single-use, expiring `Invitation`.
- [ ] **Password Policy & Hashing:** Enforce minimum password strength (8+ chars, complexity rules) via Zod; hash with `bcryptjs` (cost >= 10) or `argon2`. Never return `password` hash in any API response.
- [ ] **Real Password Reset:** Reset tokens are cryptographically random, stored hashed in DB, single-use, and expire (e.g., 15–30 minutes).
- [ ] **Token Lifecycle:** Short-lived access JWT (e.g., 15m) + revocable refresh token stored hashed in DB; revoked on logout and password change.
- [ ] **Brute-Force Protection:** Rate-limit `/auth/login`, `/auth/register`, and `/auth/forgot-password`.

## 2. Authorization & Multi-Tenant Isolation
- [ ] **Strict `organizationId` Scoping:** Every query and mutation (`findMany`, `findFirst`, `update`, `delete`) must include `organizationId: req.user.organizationId` (no `findUnique({ where: { id } })` without verifying `organizationId`).
- [ ] **Route & Action RBAC:**
  - `ADMIN` only: manage organization settings, invite/deactivate users, change user roles, delete workflows, view org-wide audit logs.
  - `MANAGER` / `ADMIN`: create/edit workflows, approve/reject gated stage transitions, assign tasks, resolve blockers.
  - `EMPLOYEE`: view only tasks assigned to or created by them; cannot edit `assigneeId`, `priority`, or bypass `requiresApproval` stages by setting `status: 'COMPLETED'` directly.
- [ ] **Frontend Route Guards:** Enforce `allowedRoles` on routes in addition to backend enforcement.

## 3. Input Validation & Data Integrity
- [ ] **Zod Validation Everywhere:** Validate `req.body`, `req.query`, and `req.params` on every endpoint; reject unknown fields (`.strict()` or explicit pick) to prevent mass assignment.
- [ ] **Safe Search & Filtering:** Never overwrite `whereClause.OR` when combining ownership filters with search filters; always compose with `AND`.
- [ ] **Database Transactions:** Wrap all multi-step mutations (`reportIssue`, `resolveIssue`, `processApproval`, `createWorkflow` with stages) in `prisma.$transaction`.
- [ ] **State Transition Guards:** Verify `approval.status === 'PENDING'` before approving/rejecting; verify `stage.workflowId === task.workflowId` before transitioning stages.

## 4. API, Network & Mobile (Capacitor / Android) Security
- [ ] **CORS Allowlist:** Restrict `cors()` to explicit allowed origins (`capacitor://localhost`, `https://localhost`, and configured web origin). No wildcard `*` with credentials.
- [ ] **Security Headers:** Enable `helmet()` on Express.
- [ ] **Safe Error Handling:** Never return `err.stack` or raw Prisma/SQL error messages to clients in production.
- [ ] **HTTPS Only:** Enforce HTTPS for all production API calls; do not enable `android:usesCleartextTraffic="true"` in production Android builds.
- [ ] **Secure Mobile Storage:** Store auth tokens in Capacitor secure/native preferences rather than plain `localStorage` where possible, and clear all tokens on logout/401.
- [ ] **No Secrets in Client Bundle:** Never expose API keys, DB URLs, or JWT secrets in `VITE_*` environment variables.
