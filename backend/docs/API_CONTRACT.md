# Workforce Mobile API — Backend Contract (`/api/v1`)

All protected endpoints require `Authorization: Bearer <accessToken>` and enforce strict multi-tenant isolation using `organizationId` from the verified user record (`authenticate` middleware). All payloads use strict Zod validation (unknown fields return `400`).

## Response Envelope
- Success: `{ "status": "success", "data": { ... } }`
- Error: `{ "status": "error", "statusCode": <number>, "message": "<string>", "errors"?: [...] }`

## Modules

### 1. Auth (`/api/v1/auth`)
- `POST /register-org` — Public; creates a new `Organization` + initial `ADMIN` user (`201`).
- `POST /accept-invite` — Public; consumes single-use hashed `Invitation` token and creates user with invited `organizationId`, `departmentId`, and `role` (`201`).
- `POST /login` — Rate-limited (per-IP & per-hashed-email); returns `{ user, accessToken, refreshToken }` (`200`).
- `POST /refresh` — Rotates opaque refresh token in `familyId`; revokes family on replay/reuse (`200` / `401`).
- `POST /logout` — Revokes current refresh token family and optionally unregisters `pushToken` (`200`).
- `POST /forgot-password` — Generic `200` (no enumeration); generates 30m SHA-256 hashed reset token.
- `POST /reset-password` — Validates single-use token, updates password, increments `tokenVersion`, revokes refresh tokens (`200`).
- `GET /me` — Authenticated user profile with organization & department (`200`).

### 2. Users (`/api/v1/users`)
- `GET /` (`ADMIN`, `MANAGER`) — Paginated org users (`?role=&departmentId=&isActive=&search=&page=&limit=`).
- `GET /:id` (`ADMIN`, `MANAGER`) — Org-scoped user details (`404` across orgs).
- `POST /invite` (`ADMIN`) — Creates 48h hashed invitation (`USER_INVITED` audit log).
- `PUT /:id` (`ADMIN`) — Updates profile/department/role; role change increments `tokenVersion` and revokes refresh tokens (`USER_ROLE_CHANGED` audit log).
- `PATCH /:id/status` (`ADMIN`) — Activates/deactivates user (prevents self-deactivation and last-admin removal); deactivation increments `tokenVersion` and revokes refresh tokens (`USER_DEACTIVATED` audit log).

### 3. Departments (`/api/v1/departments`)
- `GET /`, `GET /:id` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Org-scoped departments.
- `POST /`, `PUT /:id`, `DELETE /:id` (`ADMIN`) — Org-scoped CRUD with manager validation.

### 4. Projects (`/api/v1/projects`)
- `GET /`, `GET /:id` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Org-scoped projects (`?status=&departmentId=&search=`).
- `POST /`, `PUT /:id`, `DELETE /:id` (`ADMIN`, `MANAGER`) — Org-scoped CRUD with department/manager validation and `deadline >= startDate`.

### 5. Workflows (`/api/v1/workflows`)
- `GET /`, `GET /:id` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Org-scoped workflows with ordered stages.
- `POST /`, `PUT /:id` (`ADMIN`, `MANAGER`) — Transactional workflow & stage management.
- `PUT /:id/stages/reorder` (`ADMIN`, `MANAGER`) — `{ stageIds: string[] }` transactional stage reordering.
- `DELETE /:id` (`ADMIN`) — Hard deletes if unused; soft-deactivates (`isActive = false`) if tasks exist.

### 6. Tasks & Attachments (`/api/v1/tasks`)
- `GET /` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — `AND`-composed org, ownership (`EMPLOYEE` sees only assigned/created), and search filters.
- `GET /:id` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Task details with workflow stages, attachments, issues, approvals, and activity logs.
- `POST /` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Creates task (`EMPLOYEE` cannot assign others or create as `COMPLETED`/`APPROVED`).
- `PUT /:id` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Requires `version` for optimistic locking (`409` on conflict); enforces `EMPLOYEE` field-level RBAC (`assigneeId`, `priority`, `workflowId`), blocker guard, and `requiresApproval` stage gate (creates `PENDING` `Approval` and sets `IN_REVIEW`).
- `DELETE /:id` (`ADMIN`, `MANAGER`) — Org-scoped task deletion.
- `POST /:id/attachments` (`ADMIN`, `MANAGER`, task owner `EMPLOYEE`) — Multipart `file` upload (`<= 5 MB`, magic-byte verified `image/jpeg`, `image/png`, `application/pdf`, `text/plain`), stored privately outside web root.
- `GET /:id/attachments/:attId` (`ADMIN`, `MANAGER`, task owner `EMPLOYEE`) — Authorized attachment download with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.
- `POST /:taskId/issues` (`ADMIN`, `MANAGER`, task owner `EMPLOYEE`) — Reports blocker issue (also available at `/api/v1/issues/tasks/:taskId/issues`).

### 7. Issues (`/api/v1/issues`)
- `GET /` (`ADMIN`, `MANAGER`, `EMPLOYEE`) — Org-scoped issues (role-scoped for `EMPLOYEE`).
- `POST /tasks/:taskId/issues` (`ADMIN`, `MANAGER`, task owner `EMPLOYEE`) — Atomically creates `OPEN` issue, sets task `BLOCKED`, notifies & audits.
- `PUT /:id/resolve` (`ADMIN`, `MANAGER`) — Atomically resolves/closes issue (`409` if already resolved) and unblocks task if no open issues remain.

### 8. Approvals (`/api/v1/approvals`)
- `GET /` (`ADMIN`, `MANAGER`) — Org-scoped approval queue (`?status=&taskId=`).
- `PUT /:id/decision` (`ADMIN`, `MANAGER`) — `{ decision: "APPROVED" | "REJECTED", comments? }`; atomic `PENDING` check (`409` on concurrent race), updates task status (`APPROVED`/`COMPLETED` or `IN_PROGRESS`), notifies & audits.

### 9. Attendance (`/api/v1/attendance`)
- `GET /today` — User's local-day sessions (timezone-aware UTC bounds), active session status, and total minutes today.
- `GET /history` — Paginated history (`EMPLOYEE` restricted to own sessions; `ADMIN`/`MANAGER` can pass `?userId=`).
- `POST /check-in` — Prevents duplicate open sessions (`409`); records UTC `checkInAt` + `timezone`.
- `POST /check-out` — Requires open session (`400` if none); computes `durationMinutes` server-side.

### 10. Notifications (`/api/v1/notifications`)
- `GET /` — Current user's paginated notifications + `unreadCount`.
- `PATCH /:id/read`, `PATCH /read-all` — Marks own notifications read.
- `POST /push-token`, `DELETE /push-token` — Registers (ownership-checked) or removes `ANDROID` / `WEB` push device token for current user.

### 11. Analytics (`/api/v1/analytics`)
- `GET /dashboard` — Real MySQL aggregations scoped by role & organization.
- `GET /reports` (`ADMIN`, `MANAGER`) — Period/department report aggregations (`?startDate=&endDate=&departmentId=`).

### 12. Calendar (`/api/v1/calendar`)
- `GET /events` — Aggregates task due dates, project deadlines, and pending approvals in a bounded date range (`endDate >= startDate`, max 90 days, up to 200 items per category).

### 13. Audit (`/api/v1/audit`)
- `GET /` — Paginated org-wide `AuditLog` (`ADMIN`/`MANAGER`) or own-task `TaskActivityLog` (`EMPLOYEE`).

### 14. Settings (`/api/v1/settings`)
- `GET /profile`, `PUT /profile` — User profile and `UserPreference`.
- `PUT /password` — Verifies `currentPassword`, updates password, increments `tokenVersion`, revokes active refresh tokens.
- `GET /org` — Organization metadata.
- `PUT /org` (`ADMIN`) — Updates organization settings (`ORG_SETTINGS_UPDATED` audit log).
