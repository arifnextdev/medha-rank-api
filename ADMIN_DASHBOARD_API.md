# Admin Dashboard API

**Base URL:** `https://api.yourdomain.com/api/v1/admin`
**Audience:** Internal staff (super-admin, admin, moderator, support, editor) consuming the admin dashboard SPA.
**Companion doc:** [`SAAS_BACKEND_ARCHITECTURE.md`](./SAAS_BACKEND_ARCHITECTURE.md)

> The platform is **B2C** — `User` is the unit of ownership, no organizations.
> All money is in **BDT**, smallest unit = `paisa` (1 BDT = 100 paisa).

---

## Table of contents

1. [Conventions](#1-conventions)
2. [Authentication](#2-authentication)
3. [Admin profile (/me)](#3-admin-profile-me)
4. [Dashboard (/dashboard)](#4-dashboard-dashboard)
5. [Users (/users)](#5-users-users)
6. [Roles & permissions (/roles, /permissions)](#6-roles--permissions-roles-permissions)
7. [Audit logs (/audit-logs)](#7-audit-logs-audit-logs)
8. [Content — blogs (/content/blogs)](#8-content--blogs-contentblogs)
9. [Content — categories (/content/categories)](#9-content--categories-contentcategories)
10. [Content — tags (/content/tags)](#10-content--tags-contenttags)
11. [Content — comments (/content/comments)](#11-content--comments-contentcomments)
12. [Media library (/media)](#12-media-library-media)
13. [CMS (/cms)](#13-cms-cms)
14. [Notifications (/notifications)](#14-notifications-notifications)
15. [Payments (/payments)](#15-payments-payments)
16. [Analytics (/analytics)](#16-analytics-analytics)
17. [System (/system)](#17-system-system)
18. [Reports (/reports)](#18-reports-reports)
19. [Integrations (/integrations)](#19-integrations-integrations)
20. [API keys (/api-keys)](#20-api-keys-api-keys)
21. [Webhooks (/webhooks)](#21-webhooks-webhooks)
22. [Support / tickets (/support)](#22-support--tickets-support)
23. [Custom fields (/custom-fields)](#23-custom-fields-custom-fields)
24. [Import / export (/data)](#24-import--export-data)
25. [Admin settings (/settings)](#25-admin-settings-settings)
26. [Help center / docs (/docs)](#26-help-center--docs-docs)
27. [Global search (/search)](#27-global-search-search)
28. [Team members (/team)](#28-team-members-team)
29. [WebSocket channels](#29-websocket-channels)
30. [Error code catalogue](#30-error-code-catalogue)

---

## 1. Conventions

### 1.1 Auth header

Cookie-based (set by `POST /auth/login`):

```
Cookie: accessToken=<jwt>; refreshToken=<jwt>
```

Frontend never reads these directly (they're `httpOnly`). For local dev with REST clients, send:

```
Authorization: Bearer <accessToken>
```

### 1.2 Standard response envelope

Every JSON response (success or error) is wrapped:

```json
{
  "data": { /* payload, or null on error */ },
  "meta": { "page": 1, "pageSize": 20, "total": 134, "hasMore": true },
  "error": null,
  "requestId": "01HX9KJ4..."
}
```

On error:

```json
{
  "data": null,
  "error": {
    "code": "auth/invalid_credentials",
    "message": "Email or password is incorrect.",
    "details": null
  },
  "requestId": "01HX9KJ4..."
}
```

`error.code` is **stable and machine-readable**; the UI maps codes → localized strings.

### 1.3 Pagination

Admin list endpoints use **offset pagination** (table UIs need page numbers and totals):

```
GET /users?page=2&pageSize=20&sort=-createdAt&search=ariful&status=ACTIVE
```

| Param      | Type    | Default     | Notes                                              |
| ---------- | ------- | ----------- | -------------------------------------------------- |
| `page`     | number  | `1`         | 1-indexed                                          |
| `pageSize` | number  | `20`        | max `100`                                          |
| `sort`     | string  | `-createdAt`| Comma-separated; `-` prefix = DESC                 |
| `search`   | string  | —           | Free-text across name/email/etc. (per resource)    |
| `from`/`to`| ISO date| —           | Date-range filter on `createdAt` unless overridden |
| `status`   | enum    | —           | Resource-specific filter                           |

Response `meta`: `{ page, pageSize, total, hasMore }`.

### 1.4 Bulk actions

```
POST /users/bulk-suspend
{ "ids": ["usr_1", "usr_2", "usr_3"], "reason": "spam" }

→ { "data": { "succeeded": 2, "failed": 1, "errors": [{ "id": "usr_3", "code": "user/already_suspended" }] } }
```

### 1.5 Idempotency

Mutating endpoints accept an `Idempotency-Key` header. The same key replayed within 24 h returns the original response.

```
POST /payments/{id}/refund
Idempotency-Key: 01HX9...
```

### 1.6 Audit interceptor

Every non-`GET` admin call automatically writes an `AuditLog` row. The frontend doesn't need to do anything; just be aware that admin actions are tracked.

### 1.7 Authorization

| Role          | Default access                                                 |
| ------------- | -------------------------------------------------------------- |
| `SUPER_ADMIN` | All endpoints, all destructive ops, role assignment            |
| `ADMIN`       | Everything except `DELETE /users/:id` and role assignment      |
| `MODERATOR`   | Content + comments + user suspend; **no** payments / system    |
| `SUPPORT`     | Read user data, reset 2FA, refund; **no** content writes       |
| `EDITOR`      | Content + media + cms; **no** users / payments                 |

Each endpoint below lists `🔒 Roles:` and `🔒 Perms:`. Both must pass.

### 1.8 HTTP status codes

| Code  | Meaning                                                        |
| ----- | -------------------------------------------------------------- |
| `200` | OK                                                             |
| `201` | Created                                                        |
| `202` | Accepted (queued — see `data.jobId`)                           |
| `204` | No content (delete success)                                    |
| `400` | Validation error (`error.details` lists field issues)          |
| `401` | Not authenticated                                              |
| `403` | Authenticated but role/permission insufficient                 |
| `404` | Resource not found                                             |
| `409` | Conflict (duplicate slug, already-suspended user, etc.)        |
| `422` | Business-rule violation (e.g. cannot delete plan with subs)    |
| `429` | Rate limited                                                   |
| `500` | Unexpected server error                                        |

---

## 2. Authentication

> Admin auth is the same JWT/2FA flow as the web/mobile surface, but rate-limited harder and always requires 2FA for non-`SUPPORT` roles.

### `POST /auth/login`

🔒 Public

```json
{ "email": "admin@example.com", "password": "..." }
```

**Response (200):**

```json
{
  "data": {
    "user": { "id": "usr_01H...", "email": "admin@example.com", "name": "Ariful", "role": "SUPER_ADMIN", "isTwoFactorEnabled": true },
    "twoFactorRequired": true
  }
}
```

If `twoFactorRequired: true`, an OTP has been emailed; call `/auth/verify-2fa`. Cookies are **not** issued until 2FA passes.

If 2FA is disabled (`SUPPORT` role only, optional), cookies are set immediately and `twoFactorRequired: false`.

**Errors:** `auth/invalid_credentials`, `auth/account_blocked`, `auth/email_not_verified`, `auth/role_denied` (regular users hitting the admin login).

### `POST /auth/verify-2fa`

🔒 Public (rate-limited 5/15min/IP)

```json
{ "email": "admin@example.com", "code": "918273" }
```

On success, sets `accessToken` (15 min) + `refreshToken` (30 days) httpOnly cookies and returns the user.

### `POST /auth/refresh`

🔒 Requires valid `refreshToken` cookie (or body)

Rotates the refresh token. Reuse of an old token revokes **all** sessions for that user (likely theft).

### `POST /auth/logout`

🔒 Authenticated. Clears cookies and revokes the current `Session` row only.

### `POST /auth/logout-all`

🔒 Authenticated. Revokes every session for the current admin (useful after a perceived breach).

### `GET /auth/sessions`

🔒 Authenticated. Lists active admin sessions (device, IP, lastUsedAt) for the current user. Frontend renders this in the profile screen.

### `DELETE /auth/sessions/:id`

🔒 Authenticated, owns the session. Revokes one specific session.

---

## 3. Admin profile (/me)

### `GET /me`

🔒 Any admin role

```json
{
  "data": {
    "id": "usr_01H...",
    "email": "admin@example.com",
    "name": "Ariful Islam",
    "avatar": "https://cdn.../avatar.webp",
    "phone": "+8801...",
    "role": "SUPER_ADMIN",
    "permissions": ["user.read", "user.suspend", "blog.publish", "..."],
    "isTwoFactorEnabled": true,
    "lastLoginAt": "2026-04-28T10:21:00Z"
  }
}
```

The frontend caches `permissions` and uses it to hide/disable UI affordances (server still re-checks).

### `PATCH /me`

🔒 Any admin role

```json
{ "name": "Ariful I.", "phone": "+8801...", "avatar": "media_01H..." }
```

### `POST /me/change-password`

```json
{ "currentPassword": "...", "newPassword": "..." }
```

### `POST /me/2fa/enable` / `POST /me/2fa/disable`

Toggles 2FA. Disable requires current password. `SUPER_ADMIN` cannot disable — server rejects with `auth/2fa_required_for_role`.

### `GET /me/notifications` / `PATCH /me/notifications/:id/read` / `POST /me/notifications/read-all`

Admin's own in-app notifications (system alerts, queued report ready, etc.).

---

## 4. Dashboard (/dashboard)

One endpoint, one bundle, one loading spinner — render as cards.

### `GET /dashboard?range=30d`

🔒 Roles: any admin

| Query   | Type   | Values                                               |
| ------- | ------ | ---------------------------------------------------- |
| `range` | string | `7d`, `30d`, `90d`, `12m`, `custom` (with from/to)   |
| `from`  | date   | required if `range=custom`                           |
| `to`    | date   | required if `range=custom`                           |

**Response:**

```json
{
  "data": {
    "kpis": {
      "totalUsers":       { "value": 48210, "deltaPct": 6.2 },
      "activeUsers":      { "value": 12480, "deltaPct": 2.1 },
      "newSignups":       { "value": 384,   "deltaPct": -1.2 },
      "paidUsers":        { "value": 612,   "deltaPct": 12.5 },
      "mrr":              { "value": 245000, "deltaPct": 8.4, "currency": "BDT" },
      "arr":              { "value": 2940000, "currency": "BDT" },
      "conversionRate":   { "value": 4.8,   "deltaPct": 0.6, "unit": "percent" },
      "churnRate":        { "value": 3.2,   "deltaPct": -0.4, "unit": "percent" },
      "openTickets":      { "value": 14,    "deltaPct": -22.0 },
      "apiUsage":         { "value": 1248000, "deltaPct": 11.4, "unit": "requests" },
      "storageUsage":     { "value": 84500000000, "deltaPct": 3.1, "unit": "bytes" }
    },
    "charts": {
      "revenueOverTime":   [{ "date": "2026-04-01", "value": 8200 }],            // line
      "signupsOverTime":   [{ "date": "2026-04-01", "value": 12 }],              // bar
      "growthTrend":       [{ "date": "2026-04-01", "value": 12480 }],           // area — total active users
      "planDistribution":  [{ "planCode": "free", "count": 47598 }, { "planCode": "pro_monthly", "count": 540 }],   // donut
      "topPages":          [{ "url": "/blog/foo", "views": 1240 }],
      "trafficSources":    [{ "source": "google", "sessions": 4200 }],
      "paymentMethodMix":  [{ "method": "bkash", "amount": 120000 }, { "method": "nagad", "amount": 78000 }]
    },
    "activity":      [{ "id":"al_...", "actor":"Ariful", "action":"user.suspend", "entity":"User:usr_42", "createdAt":"..." }],
    "recentUsers":   [{ "id":"usr_...", "name":"...", "email":"...", "plan":"pro_monthly", "createdAt":"..." }],
    "recentPayments":[{ "id":"pay_...", "user":{"id":"...","name":"..."}, "amount":49900, "method":"bkash", "status":"SUCCEEDED", "paidAt":"..." }],
    "queueHealth":   [{ "name": "EMAIL", "waiting": 3, "active": 1, "failed": 0 }],
    "systemAlerts":  [{ "level": "warning", "code": "queue.failed_threshold", "message": "EMAIL queue has 12 failed jobs", "since": "..." }],
    "quickActions":  [
      { "key": "user.create",    "label": "Add user",        "href": "/users/new",         "perm": "user.create" },
      { "key": "blog.create",    "label": "New blog post",   "href": "/content/blogs/new", "perm": "blog.create" },
      { "key": "broadcast.send", "label": "Send broadcast",  "href": "/notifications/new", "perm": "notification.broadcast" },
      { "key": "report.export",  "label": "Export report",   "href": "/reports/new",       "perm": "report.create" }
    ]
  }
}
```

`activity` is the latest 20 audit-log entries; `recentUsers` and `recentPayments` are the latest 10. The frontend uses `quickActions` to render the dashboard CTA bar; entries the user lacks permission for are filtered server-side.

**Compare period:** add `compareWith=previous` to receive `kpis[*].previous` and `charts.*.previous` for overlay rendering.

### `GET /dashboard/widget/:name`

🔒 Roles: any admin

Lazy-load a single widget without re-fetching the whole bundle. `:name` ∈ `kpis | revenue | signups | growth | plan-distribution | top-pages | traffic-sources | payment-methods | activity | recent-users | recent-payments | queues | alerts | quick-actions`.

### `POST /dashboard/export`

🔒 Perms: `report.create`

Exports the dashboard for the current `range` as a PDF (or CSV of the data behind the charts). Returns `{ jobId }`; poll `/reports/:jobId`.

---

## 5. Users (/users)

### `GET /users`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `MODERATOR`, `SUPPORT`
🔒 Perms: `user.read`

Filter params:

| Param       | Values                                                                       |
| ----------- | ---------------------------------------------------------------------------- |
| `search`    | matches name, email, phone                                                   |
| `status`    | `ACTIVE`, `INACTIVE`, `BLOCKED`, `PENDING`                                   |
| `role`      | `USER`, `ADMIN`, `MODERATOR`, `SUPPORT`, `EDITOR`, `SUPER_ADMIN`             |
| `plan`      | plan code (`free`, `pro_monthly`, `pro_yearly`, ...) — `none` for free users |
| `verified`  | `true`/`false` (email verified)                                              |
| `paid`      | `true`/`false` (has active subscription)                                     |
| `country`   | ISO 3166-1 alpha-2 (`BD`, `IN`, `US`)                                        |
| `tag`       | filter by user tag (multi-value; comma-separated)                            |
| `from`/`to` | `createdAt` range                                                            |
| `sort`      | `-createdAt`, `lastLoginAt`, `-mrr`, `name`, etc.                            |

**Item shape:**

```json
{
  "id": "usr_...",
  "email": "user@example.com",
  "name": "Karim",
  "phone": "+8801...",
  "avatar": "https://...",
  "status": "ACTIVE",
  "role": "USER",
  "isEmailVerified": true,
  "isTwoFactorEnabled": false,
  "country": "BD",
  "subscription": { "planCode": "pro_monthly", "status": "ACTIVE", "renewsAt": "..." },
  "tags": ["beta-tester", "vip"],
  "lastLoginAt": "2026-04-27T12:00:00Z",
  "createdAt": "2025-08-12T...",
  "blockedUntil": null
}
```

**Default table columns** (mapped to design §7): Avatar, Name, Email, Role, Status, Plan, Country, Last login, Created date, Actions. The frontend renders a "column visibility" menu — server returns all fields, client picks.

### `GET /users/:id`

🔒 Roles: any admin
🔒 Perms: `user.read`

Returns the full user. The detail page (design §7) maps to these sub-objects:

| Detail page section   | Field in response                                          |
| --------------------- | ---------------------------------------------------------- |
| Profile info          | `profile` (id, email, name, phone, avatar, role, status, country, ...) |
| Usage summary         | `usage` ({ blogsCreated, commentsPosted, lastSeen, ... })  |
| Activity history      | `recentActivity` (last 20 audit entries by/on the user)    |
| Billing summary       | `billing` ({ plan, status, mrr, lifetimeRevenue, lastPaymentAt }) |
| Login sessions        | `sessions` (active sessions with device + IP + lastUsedAt) |
| Login history         | `loginHistory` (last 10)                                   |
| Notes / tags          | `notes` (admin-only notes) + `tags` (string list)          |
| Internal admin actions| `availableActions` (filtered by your perms)                |

### `POST /users/:id/notes`

🔒 Perms: `user.notes.write`

```json
{ "body": "Confirmed identity over phone, ticket #4821", "pinned": false }
```

Internal-only; never shown to the end user.

### `PATCH /users/:id/notes/:noteId` / `DELETE /users/:id/notes/:noteId`

### `POST /users/:id/tags` / `DELETE /users/:id/tags/:tag`

```json
{ "tag": "vip" }
```

Tags are free-form strings used for segmentation (see broadcast composer in §14).

### `POST /users/:id/resend-verification`

🔒 Perms: `user.update`

Re-sends the email-verification OTP. Rate-limited to 3 / hour / user.

### `POST /users`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `user.create`

```json
{
  "email": "new@example.com",
  "name": "New User",
  "phone": "+8801...",
  "password": null,                   // null = send password-set email
  "role": "USER",
  "skipEmailVerification": false
}
```

### `PATCH /users/:id`

🔒 Perms: `user.update`

Partial update of profile. Cannot change `role` here — see `/users/:id/role`.

### `POST /users/:id/role`

🔒 Roles: `SUPER_ADMIN` only
🔒 Perms: `user.role.assign`

```json
{ "role": "MODERATOR" }
```

### `POST /users/:id/suspend`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `MODERATOR`
🔒 Perms: `user.suspend`

```json
{ "reason": "Spam reports", "until": "2026-05-15T00:00:00Z" }   // until=null → indefinite
```

Sets `User.status = BLOCKED`, sets `blockedUntil`, revokes all sessions, sends email.

### `POST /users/:id/unsuspend`

Reverses suspension. `status → ACTIVE`, `blockedUntil → null`.

### `POST /users/:id/reset-password`

🔒 Perms: `user.reset_password`

Sends a password-reset email. Optional body `{ "expirePreviousSessions": true }`.

### `POST /users/:id/reset-2fa`

🔒 Perms: `user.reset_2fa`

Disables 2FA on the account (used when the user lost their device). Logs an audit entry, emails the user.

### `POST /users/:id/impersonate`

🔒 Roles: `SUPER_ADMIN` only
🔒 Perms: `user.impersonate`

```json
{ "reason": "Debugging payment issue, ticket #4821" }
```

**Response:**

```json
{ "data": { "impersonationToken": "imp_...", "expiresAt": "..." } }
```

The frontend opens the user-app with this token; the backend tags every request as `impersonatedBy: <admin-id>` in audit logs and disables destructive actions (cannot delete account, cannot change password while impersonating).

### `DELETE /users/:id`

🔒 Roles: `SUPER_ADMIN` only
🔒 Perms: `user.delete`

Soft-delete (sets `User.deletedAt`, anonymizes PII per §4.4 of the architecture). Hard delete is a separate cron job after 30 days.

### `POST /users/bulk-suspend`, `POST /users/bulk-delete`, `POST /users/bulk-export`

```json
{ "ids": ["usr_1", "usr_2"], "reason": "..." }
```

`bulk-export` returns `202 Accepted` with `{ jobId }`; poll `/reports/:jobId` (see §18).

### `GET /users/:id/sessions`, `DELETE /users/:id/sessions/:sessionId`, `DELETE /users/:id/sessions` (revoke all)

🔒 Perms: `user.session.read`, `user.session.revoke`

### `GET /users/:id/login-history?page=1`

🔒 Perms: `user.read`

Returns paginated `LoginHistory` rows.

### `GET /users/:id/devices`

Push-notification device tokens registered for this user.

### `GET /users/:id/payments`, `GET /users/:id/subscriptions`

User-scoped views of payments/subscriptions (see §15 for full schemas).

---

## 6. Roles & permissions (/roles, /permissions)

### `GET /roles`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `role.read`

```json
{
  "data": [
    { "id": "rol_...", "name": "MODERATOR", "description": "Content moderation", "userCount": 4, "permissions": ["blog.read","blog.delete","comment.moderate"] }
  ]
}
```

### `POST /roles`

🔒 Roles: `SUPER_ADMIN`
🔒 Perms: `role.create`

```json
{ "name": "JUNIOR_SUPPORT", "description": "Tier-1 support", "permissions": ["user.read","user.reset_password"] }
```

### `PATCH /roles/:id`

🔒 Perms: `role.update`

Update name/description/permissions. The built-in roles (`SUPER_ADMIN`, `USER`) are read-only on `name` but their permissions are editable.

### `DELETE /roles/:id`

🔒 Roles: `SUPER_ADMIN`
🔒 Perms: `role.delete`

Fails with `role/in_use` (422) if any user holds the role; the response includes `affectedUsers: number`.

### `GET /permissions`

🔒 Perms: `role.read`

```json
{
  "data": {
    "User":  ["user.read","user.create","user.suspend","user.delete","user.impersonate"],
    "Blog":  ["blog.read","blog.create","blog.update","blog.delete","blog.publish"],
    "...":   []
  }
}
```

Read from the typed `PERMISSIONS` const — adding a new permission requires a code change + migration (no UI to create permissions, only to assign).

---

## 7. Audit logs (/audit-logs)

### `GET /audit-logs`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `SUPPORT`
🔒 Perms: `audit.read`

| Filter      | Notes                                                          |
| ----------- | -------------------------------------------------------------- |
| `actorId`   | filter by admin who performed the action                       |
| `entity`    | `User`, `Blog`, `Subscription`, ...                            |
| `entityId`  | specific entity                                                |
| `action`    | exact match (`user.suspend`) or prefix (`user.*`)              |
| `from`/`to` | createdAt range                                                |
| `ip`        | exact                                                          |
| `search`    | full-text on `changes` JSON                                    |

**Item:**

```json
{
  "id": "al_...",
  "actor": { "id": "usr_admin", "name": "Ariful", "role": "SUPER_ADMIN" },
  "action": "user.suspend",
  "entity": "User",
  "entityId": "usr_42",
  "changes": { "status": { "from": "ACTIVE", "to": "BLOCKED" }, "blockedUntil": { "from": null, "to": "2026-05-15..." } },
  "ip": "103.x.x.x",
  "userAgent": "Mozilla/5.0 ...",
  "createdAt": "2026-04-28T10:22:00Z"
}
```

### `GET /audit-logs/:id`

Single entry with full diff.

### `POST /audit-logs/export`

🔒 Perms: `audit.export`

Queues CSV export (filters in body), returns `{ jobId }`.

---

## 8. Content — blogs (/content/blogs)

### `GET /content/blogs`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `MODERATOR`, `EDITOR`
🔒 Perms: `blog.read`

| Filter        | Values                                                |
| ------------- | ----------------------------------------------------- |
| `status`      | `DRAFT`, `PUBLISHED`, `SCHEDULED`, `ARCHIVED`         |
| `authorId`    | user id                                               |
| `categoryId`  | category id                                           |
| `tag`         | tag slug                                              |
| `featured`    | `true`/`false`                                        |
| `deleted`     | `true` to include soft-deleted                        |
| `search`      | title, slug, excerpt                                  |

### `GET /content/blogs/:id`

Returns full blog incl. SEO meta, comment count, view count, etc.

### `POST /content/blogs`

🔒 Perms: `blog.create`

```json
{
  "title": "...",
  "slug": "...",                       // optional, auto-generated if omitted
  "excerpt": "...",
  "content": "<p>...</p>",             // HTML, sanitized server-side
  "featuredImage": "media_01H...",     // Media id
  "categoryId": "cat_01H...",
  "tags": ["tag_01H...", "tag_..."],
  "status": "DRAFT",
  "scheduledFor": null,
  "isFeatured": false,
  "allowComments": true,
  "isIndexable": true,
  "seo": {
    "metaTitle": "...",
    "metaDescription": "...",
    "focusKeyword": "...",
    "keywords": ["...","..."],
    "canonicalUrl": null,
    "schemaType": "BlogPosting",
    "og": { "title": "...", "description": "...", "image": "media_..." },
    "twitter": { "title": "...", "description": "...", "image": "media_..." }
  }
}
```

### `PATCH /content/blogs/:id`

Partial update. Returns `409 blog/slug_taken` on slug conflict.

### `POST /content/blogs/:id/publish`

🔒 Perms: `blog.publish`

Sets `status=PUBLISHED`, `publishedAt=now()`, queues sitemap regeneration + RSS update.

### `POST /content/blogs/:id/unpublish`

Reverts to `DRAFT`.

### `POST /content/blogs/:id/schedule`

```json
{ "scheduledFor": "2026-05-01T09:00:00Z" }
```

Status becomes `SCHEDULED`; a cron worker flips it to `PUBLISHED` at the time.

### `POST /content/blogs/:id/feature` / `POST /content/blogs/:id/unfeature`

Toggles `isFeatured`.

### `DELETE /content/blogs/:id`

Soft-delete (sets `deletedAt`).

### `POST /content/blogs/:id/restore`

Restores a soft-deleted blog.

### `DELETE /content/blogs/:id/permanent`

🔒 Roles: `SUPER_ADMIN` only
🔒 Perms: `blog.delete.permanent`

Hard delete. Cascades: `BlogTag`, `BlogView`. Comments are anonymized.

### `POST /content/blogs/bulk-publish`, `bulk-unpublish`, `bulk-delete`, `bulk-feature`

Body: `{ "ids": [...] }`.

### `POST /content/blogs/:id/duplicate`

Returns a new draft with the same content + `(copy)` suffix.

### `GET /content/blogs/:id/revisions` *(future, marked with `?` in §15.7 of arch doc)*

Returns version history if revisioning is enabled.

### `GET /content/blogs/:id/analytics`

```json
{
  "data": {
    "views": { "total": 12450, "unique": 8210, "deltaPct": 5.2 },
    "viewsOverTime": [...],
    "readingTimeAvg": 245,           // seconds
    "topReferrers": [...],
    "topCountries": [...],
    "comments": { "total": 42, "pending": 3 }
  }
}
```

---

## 9. Content — categories (/content/categories)

### `GET /content/categories`

🔒 Perms: `category.read`

Returns flat list with `parentId`. Frontend builds the tree.

| Filter   | Values                  |
| -------- | ----------------------- |
| `status` | `ACTIVE`, `INACTIVE`    |
| `tree`   | `true` to receive nested |

### `GET /content/categories/tree`

Convenience endpoint: returns the full nested tree.

### `POST /content/categories`

```json
{ "name": "Technology", "slug": "technology", "parentId": null, "icon": "media_..." }
```

### `PATCH /content/categories/:id`

### `POST /content/categories/:id/move`

```json
{ "newParentId": "cat_...", "position": 2 }    // newParentId=null = root
```

### `DELETE /content/categories/:id`

Fails with `category/in_use` (422) if blogs reference it. Optional `?reassignTo=cat_...` to migrate.

### `POST /content/categories/reorder`

```json
{ "parentId": null, "ids": ["cat_a","cat_b","cat_c"] }
```

---

## 10. Content — tags (/content/tags)

CRUD: `GET /content/tags`, `GET /content/tags/:id`, `POST`, `PATCH`, `DELETE`.

### `POST /content/tags/merge`

🔒 Perms: `tag.merge`

```json
{ "sourceIds": ["tag_a","tag_b"], "targetId": "tag_c" }
```

Reassigns all `BlogTag` rows, deletes the source tags.

---

## 11. Content — comments (/content/comments)

### `GET /content/comments`

🔒 Perms: `comment.moderate`

| Filter    | Values                                            |
| --------- | ------------------------------------------------- |
| `status`  | `PENDING`, `APPROVED`, `SPAM`, `REJECTED`         |
| `blogId`  | filter to one post                                |
| `userId`  | filter to one author                              |
| `flagged` | `true` for user-reported comments                 |
| `search`  | comment content                                   |

### `POST /content/comments/:id/approve` / `:id/reject` / `:id/spam`

🔒 Perms: `comment.moderate`

### `DELETE /content/comments/:id`

Soft-delete.

### `POST /content/comments/bulk-moderate`

```json
{ "ids": ["cm_..."], "action": "spam" }
```

---

## 12. Media library (/media)

### `GET /media`

🔒 Perms: `media.read`

| Filter     | Values                                                       |
| ---------- | ------------------------------------------------------------ |
| `folder`   | folder name                                                  |
| `mimeType` | prefix match: `image/`, `video/`, `application/pdf`          |
| `uploader` | userId                                                       |
| `unused`   | `true` returns media not referenced anywhere                 |

**Item:**

```json
{
  "id": "med_...",
  "filename": "hero.jpg",
  "url": "https://cdn.../uploads/hero.jpg",
  "thumbUrl": "https://cdn.../uploads/hero-thumb.webp",
  "mimeType": "image/jpeg",
  "size": 248104,
  "width": 1920,
  "height": 1080,
  "folder": "blog",
  "uploader": { "id": "usr_...", "name": "..." },
  "createdAt": "...",
  "scanStatus": "CLEAN"
}
```

### `POST /media/presign`

🔒 Perms: `media.create`

Direct-to-S3 upload flow:

```json
{ "filename": "hero.jpg", "mimeType": "image/jpeg", "size": 248104, "folder": "blog" }
```

**Response:**

```json
{
  "data": {
    "uploadUrl": "https://s3.../...?signature=...",
    "method": "PUT",
    "headers": { "Content-Type": "image/jpeg" },
    "key": "blog/01HX.../hero.jpg",
    "mediaId": "med_pending_..."
  }
}
```

Frontend `PUT`s the file directly to S3 with the given headers, then calls `/media/confirm` below.

### `POST /media/confirm`

```json
{ "mediaId": "med_pending_...", "alt": "Optional alt text" }
```

Server verifies the S3 object exists, queues virus scan + thumbnail generation, returns the final media record (with `scanStatus: "PENDING"`).

### `POST /media/upload`

🔒 Perms: `media.create`

Server-proxied upload (multipart/form-data). Use for files < 5 MB or when client-side direct upload is impractical. Same response shape as `/media/confirm`.

### `PATCH /media/:id`

Update `alt`, `folder`, `filename` (display only — S3 key unchanged).

### `DELETE /media/:id`

🔒 Perms: `media.delete`

Soft-deletes the row, keeps the S3 object for 30 days (recovery window).

### `POST /media/:id/restore`

### `DELETE /media/:id/permanent`

🔒 Roles: `SUPER_ADMIN` only

Removes from S3.

### `POST /media/bulk-delete`, `POST /media/bulk-move` (`{ ids, folder }`)

### `GET /media/folders`

```json
{ "data": ["uploads", "blog", "logos", "users/avatars"] }
```

### `POST /media/:id/scan`

Re-trigger virus scan.

---

## 13. CMS (/cms)

### Site settings

#### `GET /cms/site-settings`

🔒 Perms: `cms.read` (or public read for the public surface)

```json
{
  "data": {
    "siteName": "Acme",
    "siteUrl": "https://acme.com",
    "siteDescription": "...",
    "logo": "https://cdn.../logo.png",
    "favicon": "https://cdn.../favicon.ico",
    "contactEmail": "support@acme.com",
    "contactPhone": "+8801...",
    "contactAddress": "Dhaka, BD",
    "socialLinks": { "facebook": "...", "youtube": "..." },
    "businessHours": "Sun–Thu 10:00–18:00",
    "timezone": "Asia/Dhaka",
    "language": "en",
    "currency": "BDT",
    "updatedAt": "...",
    "updatedBy": { "id": "...", "name": "..." }
  }
}
```

#### `PATCH /cms/site-settings`

🔒 Perms: `cms.update`

Partial update. Invalidates the cache key `cms:site-settings`.

#### `POST /cms/site-settings/logo` / `favicon`

Multipart upload helper (or pass `mediaId` from `/media/upload`).

### SEO settings

#### `GET /cms/seo` / `PATCH /cms/seo`

Same shape as architecture doc's `SEOSettings` model (meta title/description/keywords, OG, Twitter Card, canonicalUrl, robotsDirectives, structuredData, googleSiteVerification, googleAnalyticsId, googleTagManagerId, facebookPixelId, facebookAppId).

### Static pages

| Method | Endpoint              | Notes                                                |
| ------ | --------------------- | ---------------------------------------------------- |
| GET    | `/cms/pages`          | List with status filter                              |
| GET    | `/cms/pages/:id`      |                                                      |
| POST   | `/cms/pages`          | Body similar to blog: `{ slug, title, content, seo }` |
| PATCH  | `/cms/pages/:id`      |                                                      |
| POST   | `/cms/pages/:id/publish` / `unpublish`                              |
| DELETE | `/cms/pages/:id`      |                                                      |

### Redirects

| Method | Endpoint                  | Notes                                      |
| ------ | ------------------------- | ------------------------------------------ |
| GET    | `/cms/redirects`          | search by `from`/`to`                      |
| POST   | `/cms/redirects`          | `{ from, to, statusCode: 301 \| 302, isActive }` |
| PATCH  | `/cms/redirects/:id`      |                                            |
| DELETE | `/cms/redirects/:id`      |                                            |
| POST   | `/cms/redirects/import`   | CSV import (queued, returns `{ jobId }`)   |

### Sitemap

#### `POST /cms/sitemap/regenerate`

🔒 Perms: `cms.update`

Queues sitemap rebuild; returns `{ jobId }`.

#### `GET /cms/sitemap/stats`

```json
{ "data": { "totalUrls": 1240, "lastGenerated": "...", "size": 248104 } }
```

---

## 14. Notifications (/notifications)

### Templates

| Method | Endpoint                       | Notes                                            |
| ------ | ------------------------------ | ------------------------------------------------ |
| GET    | `/notifications/templates`     | filter by `channel` (`email`/`push`/`in_app`)    |
| GET    | `/notifications/templates/:id` |                                                  |
| POST   | `/notifications/templates`     |                                                  |
| PATCH  | `/notifications/templates/:id` |                                                  |
| POST   | `/notifications/templates/:id/preview` | `{ "variables": { "name": "Karim" } }` → rendered HTML/text |
| DELETE | `/notifications/templates/:id` |                                                  |

**Template body:**

```json
{
  "code": "user.welcome",
  "channel": "email",
  "locale": "en",
  "subject": "Welcome to {{ siteName }}",
  "body": "<p>Hi {{ name }}, ...</p>",
  "variables": ["name", "siteName"],
  "isActive": true
}
```

### Broadcast

#### `POST /notifications/broadcast`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `notification.broadcast`

```json
{
  "title": "Eid sale!",
  "body": "Get 50% off until April 30.",
  "channels": ["push", "in_app", "email"],
  "audience": {
    "type": "segment",                  // "all" | "segment" | "user_ids"
    "segment": {
      "filters": { "status": "ACTIVE", "lastLoginAt": { "lt": "2026-04-01" } },
      "estimateOnly": false
    }
  },
  "scheduleAt": null,                    // null = send now
  "deeplink": "app://promotions/eid",
  "templateId": "tpl_..."
}
```

**Response:**

```json
{ "data": { "broadcastId": "bc_...", "estimatedRecipients": 8210, "status": "SCHEDULED" } }
```

#### `GET /notifications/broadcasts` / `GET /notifications/broadcasts/:id`

Status, recipients, opens, clicks, failures.

#### `POST /notifications/broadcasts/:id/cancel`

If `status=SCHEDULED`.

#### `POST /notifications/audience/estimate`

```json
{ "filters": { "status": "ACTIVE" } }
→ { "data": { "count": 12480 } }
```

Used by the broadcast composer UI.

---

## 15. Payments (/payments)

> All amounts in **paisa** (BDT × 100). Currency always `"BDT"` for this kit.

### Plans

| Method | Endpoint                | Notes                                         |
| ------ | ----------------------- | --------------------------------------------- |
| GET    | `/payments/plans`       | filter by `isPublic`, `interval`              |
| GET    | `/payments/plans/:id`   |                                               |
| POST   | `/payments/plans`       | `SUPER_ADMIN` only                            |
| PATCH  | `/payments/plans/:id`   | cannot change `code` or `interval` after subs exist |
| DELETE | `/payments/plans/:id`   | fails with `plan/in_use` if subs exist        |

**Plan body:**

```json
{
  "code": "pro_monthly",
  "name": "Pro",
  "description": "...",
  "amount": 49900,                     // 499 BDT
  "currency": "BDT",
  "interval": "MONTH",
  "intervalCount": 1,
  "trialDays": 7,
  "features": { "removeAds": true, "maxBlogs": 100, "prioritySupport": true },
  "isPublic": true,
  "sortOrder": 10
}
```

### Subscriptions

#### `GET /payments/subscriptions`

| Filter         | Values                                                  |
| -------------- | ------------------------------------------------------- |
| `status`       | `TRIALING`, `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED` |
| `planId`       |                                                         |
| `userId`       |                                                         |
| `expiringIn`   | days (e.g. `7` → renewals due within 7 days)            |
| `from`/`to`    | `currentPeriodEnd` range                                |

#### `GET /payments/subscriptions/:id`

```json
{
  "data": {
    "id": "sub_...",
    "user": { "id": "...", "name": "...", "email": "..." },
    "plan": { "id": "...", "code": "pro_monthly", "name": "Pro" },
    "status": "ACTIVE",
    "currentPeriodStart": "...",
    "currentPeriodEnd": "...",
    "cancelAtPeriodEnd": false,
    "trialEndsAt": null,
    "lastPayment": { "id": "pay_...", "amount": 49900, "method": "bkash", "paidAt": "..." },
    "history": [...]
  }
}
```

#### `POST /payments/subscriptions/:id/cancel`

🔒 Perms: `subscription.cancel`

```json
{ "atPeriodEnd": true, "reason": "User requested" }
```

#### `POST /payments/subscriptions/:id/resume`

Reverses a `cancelAtPeriodEnd: true`.

#### `POST /payments/subscriptions/:id/extend`

🔒 Roles: `SUPER_ADMIN` only

```json
{ "days": 7, "reason": "Compensation for outage" }
```

Pushes `currentPeriodEnd` forward without charging.

### Transactions / payments

#### `GET /payments/transactions`

| Filter        | Values                                                         |
| ------------- | -------------------------------------------------------------- |
| `status`      | `PENDING`, `SUCCEEDED`, `FAILED`, `REFUNDED`                   |
| `provider`    | `SSLCOMMERZ`, `BKASH`, `NAGAD`, `MANUAL`                       |
| `method`      | `bkash`, `nagad`, `card`, `rocket`, `bank`                     |
| `userId`      |                                                                |
| `phone`       | `customerPhone` exact or suffix-match                          |
| `providerRef` | gateway tran_id / paymentID                                    |
| `from`/`to`   | `paidAt` range                                                 |
| `min`/`max`   | amount range (paisa)                                           |

**Item:**

```json
{
  "id": "pay_...",
  "user": { "id": "...", "email": "...", "phone": "+8801..." },
  "subscriptionId": "sub_...",
  "provider": "BKASH",
  "providerRef": "TRX0NHX1234",
  "method": "bkash",
  "amount": 49900,
  "currency": "BDT",
  "status": "SUCCEEDED",
  "customerPhone": "+8801XXXXXXXX",
  "refundedAmount": 0,
  "failureReason": null,
  "paidAt": "2026-04-15T08:32:00Z",
  "createdAt": "2026-04-15T08:31:42Z"
}
```

#### `GET /payments/transactions/:id`

Full record incl. `rawCallback` (provider's verified payload — for debugging).

#### `POST /payments/transactions/:id/refund`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `SUPPORT`
🔒 Perms: `payment.refund`

```json
{ "amount": 49900, "reason": "Customer cancellation within 7 days" }
```

Returns the `Refund` row with `status: "PENDING"`; webhook updates it to `DONE`.

#### `POST /payments/transactions/:id/verify`

Force a re-verification call to the provider (used when admin suspects a missed callback).

#### `POST /payments/transactions/manual`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `payment.manual_create`

Mark an offline / bank-transfer payment as received:

```json
{
  "userId": "usr_...",
  "subscriptionId": "sub_...",        // optional — server creates one if planId given
  "planId": "pln_...",
  "amount": 49900,
  "method": "bank",
  "providerRef": "BANK-REF-001",
  "paidAt": "2026-04-28T10:00:00Z",
  "note": "Cash received at office"
}
```

#### `GET /payments/transactions/export`

🔒 Perms: `payment.export`

Body identical to list filters, returns `{ jobId }`.

### Refunds

| Method | Endpoint                 | Notes                              |
| ------ | ------------------------ | ---------------------------------- |
| GET    | `/payments/refunds`      | filter by `status`, `paymentId`    |
| GET    | `/payments/refunds/:id`  |                                    |

### Coupons / promotions

```prisma
model Coupon {
  id              String   @id @default(cuid())
  code            String   @unique                // case-insensitive lookup
  description     String?
  discountType    DiscountType                    // PERCENT / FIXED
  discountValue   Int                             // percent (0-100) or paisa
  appliesTo       Json                            // { plans: ["pro_monthly"], firstPaymentOnly: true }
  maxRedemptions  Int?
  redemptions     Int      @default(0)
  perUserLimit    Int      @default(1)
  startsAt        DateTime?
  expiresAt       DateTime?
  isActive        Boolean  @default(true)
  createdBy       String
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}

model CouponRedemption {
  id         String   @id @default(cuid())
  couponId   String
  userId     String
  paymentId  String?
  amountOff  Int
  redeemedAt DateTime @default(now())

  coupon     Coupon   @relation(fields: [couponId], references: [id])

  @@unique([couponId, userId, paymentId])
  @@index([couponId])
}
```

| Method | Endpoint                            | Notes                                                  |
| ------ | ----------------------------------- | ------------------------------------------------------ |
| GET    | `/payments/coupons`                 | filter by `isActive`, `expired`, `code`                |
| GET    | `/payments/coupons/:id`             | includes `redemptions` count + recent redeemers        |
| POST   | `/payments/coupons`                 | `SUPER_ADMIN`, `ADMIN`. Body matches schema above.     |
| PATCH  | `/payments/coupons/:id`             | cannot change `code` after first redemption            |
| POST   | `/payments/coupons/:id/deactivate`  | sets `isActive=false`; existing redemptions kept       |
| DELETE | `/payments/coupons/:id`             | only if `redemptions === 0`, else 422 `coupon/in_use`  |
| POST   | `/payments/coupons/validate`        | `{ code, planId, userId }` → `{ valid, amountOff, reason? }` |
| GET    | `/payments/coupons/:id/redemptions` | paginated redemption history                           |

### Failed payments — retry

#### `POST /payments/transactions/:id/retry`

🔒 Perms: `payment.retry`

Used by support to re-attempt a failed charge (e.g. user got a new bKash PIN). Server creates a fresh `Payment` row pointing to the same subscription and returns a new checkout URL the support agent can email to the user.

```json
{ "method": "bkash" }   // optional — defaults to last successful method
→
{ "data": { "paymentId": "pay_...", "checkoutUrl": "https://..." } }
```

### Usage meters (per-user, plan-scoped)

#### `GET /payments/usage/:userId`

🔒 Perms: `subscription.read`

```json
{
  "data": {
    "plan": { "code": "pro_monthly", "limits": { "maxBlogs": 100, "storageBytes": 10737418240 } },
    "metrics": [
      { "key": "blogs",        "used": 42,         "limit": 100,        "unit": "count" },
      { "key": "storageBytes", "used": 4823104228, "limit": 10737418240, "unit": "bytes" },
      { "key": "apiCalls",     "used": 18450,      "limit": 100000,     "unit": "count", "windowDays": 30 }
    ],
    "periodStart": "2026-04-01T00:00:00Z",
    "periodEnd":   "2026-04-30T23:59:59Z"
  }
}
```

The frontend renders progress bars on the user detail page and on `/billing` (admin's own usage view).

### Trial status indicator

`Subscription` items include `trialEndsAt`. The frontend computes:

- `status === "TRIALING"` → show "Trial — N days left"
- `status === "ACTIVE"` and was previously `TRIALING` → show "Trial converted on …"
- `currentPeriodEnd - now < 7 days` → show "Renews in N days"
- `cancelAtPeriodEnd && status === "ACTIVE"` → show "Cancels on …"

No new endpoint — the data is already in `GET /payments/subscriptions/:id`.

### Plan distribution chart data

#### `GET /payments/stats/plan-distribution?range=30d`

🔒 Perms: `payment.read`

```json
{ "data": [
  { "planCode": "free",         "count": 47598, "mrr": 0 },
  { "planCode": "pro_monthly",  "count":   540, "mrr": 269460 },
  { "planCode": "pro_yearly",   "count":    72, "mrr":  35976 }
] }
```

Renders the donut on `/dashboard` and the breakdown table on `/billing`.

### Reconciliation

#### `GET /payments/reconciliation?provider=BKASH&date=2026-04-27`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `payment.reconcile`

```json
{
  "data": {
    "provider": "BKASH",
    "date": "2026-04-27",
    "providerCount": 142,
    "providerAmount": 7104500,
    "ourCount": 141,
    "ourAmount": 7054600,
    "missing": [
      { "providerRef": "TRX0...", "amount": 49900, "phone": "+8801...", "atProvider": "..." }
    ],
    "extra": []
  }
}
```

#### `POST /payments/reconciliation/import`

🔒 Perms: `payment.reconcile`

Upload a CSV from the gateway portal; server matches, marks any `Payment` we missed as `SUCCEEDED`, creates `discrepancy` audit entries.

---

## 16. Analytics (/analytics)

These are **server-computed** endpoints reading from `BlogView`, `Payment`, `User`, etc. They do **not** call out to GA4; that's separate (server-side tracking via `analyticsService`).

### `GET /analytics/traffic?range=30d`

🔒 Perms: `analytics.read`

```json
{
  "data": {
    "totals": { "pageviews": 124800, "uniqueVisitors": 42100, "deltaPct": 4.1 },
    "overTime": [{ "date": "2026-04-01", "pageviews": 4200, "uniqueVisitors": 1500 }],
    "byCountry": [{ "country": "BD", "sessions": 38000 }, ...],
    "byDevice":  [{ "device": "mobile", "sessions": 80000 }, ...],
    "bySource":  [{ "source": "google", "sessions": 22000 }, ...]
  }
}
```

### `GET /analytics/content?range=30d`

```json
{
  "data": {
    "topBlogs":      [{ "id": "blog_...", "title": "...", "views": 4200, "readingTimeAvg": 245 }],
    "topCategories": [{ "id": "cat_...", "name": "Tech", "views": 18000 }],
    "topAuthors":    [{ "id": "usr_...", "name": "...", "views": 22000, "blogs": 14 }]
  }
}
```

### `GET /analytics/revenue?range=30d`

```json
{
  "data": {
    "mrr":              { "value": 245000, "deltaPct": 8.4 },
    "arr":              { "value": 2940000 },
    "arpu":             { "value": 4002, "currency": "BDT" },
    "ltv":              { "value": 32500 },
    "churnRate":        { "value": 3.2, "unit": "percent" },
    "newSubscriptions": [{ "date": "2026-04-01", "count": 12, "amount": 5988 }],
    "byPlan":           [{ "planCode": "pro_monthly", "subs": 240, "mrr": 119760 }],
    "byMethod":         [{ "method": "bkash", "amount": 120000, "count": 240 }]
  }
}
```

### `GET /analytics/users?range=30d`

```json
{
  "data": {
    "newSignups":    { "value": 384, "overTime": [...] },
    "activeUsers":   { "dau": 2410, "wau": 8800, "mau": 12480 },
    "retention":     [{ "cohort": "2026-W14", "week0": 100, "week1": 42, "week2": 28, "week3": 22 }],
    "byCountry":     [...],
    "byPlatform":    [{ "platform": "android", "count": 8200 }, ...]
  }
}
```

### Funnels

#### `GET /analytics/funnels`

🔒 Perms: `analytics.read`

Returns the list of saved funnel definitions.

#### `POST /analytics/funnels`

```json
{
  "name": "Signup → First payment",
  "steps": [
    { "key": "signup",        "event": "user.created" },
    { "key": "verify_email",  "event": "user.email_verified" },
    { "key": "first_payment", "event": "payment.succeeded", "filters": { "isFirstPayment": true } },
    { "key": "renewal",       "event": "payment.succeeded", "filters": { "isFirstPayment": false } }
  ],
  "windowDays": 30
}
```

#### `GET /analytics/funnels/:id?range=30d&segment=...`

```json
{
  "data": {
    "id": "fn_...",
    "name": "Signup → First payment",
    "steps": [
      { "key": "signup",        "count": 384, "rate": 1.0,   "dropOff": 0 },
      { "key": "verify_email",  "count": 318, "rate": 0.828, "dropOff": 66 },
      { "key": "first_payment", "count":  46, "rate": 0.144, "dropOff": 272 },
      { "key": "renewal",       "count":  41, "rate": 0.891, "dropOff": 5 }
    ]
  }
}
```

#### `PATCH /analytics/funnels/:id`, `DELETE /analytics/funnels/:id`

### Cohort retention

#### `GET /analytics/cohorts?type=signup&range=12w`

🔒 Perms: `analytics.read`

```json
{
  "data": {
    "type": "signup",
    "cohorts": [
      { "cohort": "2026-W14", "size": 412, "retention": [100, 42, 28, 22, 19, 17, 16] },
      { "cohort": "2026-W15", "size": 388, "retention": [100, 44, 30, 24, 20, 18,  null] }
    ],
    "weeks": 7
  }
}
```

`retention[i]` = % of cohort active in week `i` after their cohort week. `null` for weeks that haven't elapsed yet.

### Plan conversion

#### `GET /analytics/plan-conversion?range=30d`

```json
{
  "data": {
    "freeToTrial":      { "count": 184, "rate": 0.482 },
    "trialToPaid":      { "count":  62, "rate": 0.337 },
    "paidToCancel":     { "count":  19, "rate": 0.031 },
    "byPlan": [
      { "planCode": "pro_monthly", "newSubs": 48, "churn": 14 }
    ]
  }
}
```

### Feature usage

#### `GET /analytics/feature-usage?range=30d`

🔒 Perms: `analytics.read`

```json
{
  "data": [
    { "feature": "blog.publish",      "users": 412, "events": 3820 },
    { "feature": "comment.create",    "users": 940, "events": 8210 },
    { "feature": "media.upload",      "users": 318, "events": 1240 }
  ]
}
```

Powered by the existing `@TrackEvent` decorator.

### Saved views

#### `GET /analytics/views`

```json
{ "data": [{ "id": "vw_...", "name": "BD users — last 30d", "scope": "traffic", "filters": {...}, "isShared": false }] }
```

#### `POST /analytics/views`

```json
{ "name": "BD users — last 30d", "scope": "traffic", "filters": { "country": "BD", "range": "30d" }, "isShared": true }
```

#### `PATCH /analytics/views/:id` / `DELETE /analytics/views/:id`

#### `POST /analytics/views/:id/share`

Generates a signed URL the admin can share internally. The recipient still needs admin auth to view; the URL just preserves the filter set.

```json
{ "data": { "url": "https://admin.app.com/analytics/traffic?view=vw_...&token=...", "expiresAt": "..." } }
```

### Export

#### `POST /analytics/export`

🔒 Perms: `analytics.export`

```json
{ "scope": "traffic", "format": "csv", "filters": { "range": "30d" }, "compareWith": "previous" }
```

Returns `{ jobId }`. Supported formats: `csv`, `pdf` (rendered chart bundle). PDF includes the chart images server-rendered via headless Chrome.

---

## 17. System (/system)

### Health

#### `GET /system/health`

🔒 Roles: any admin
🔒 Perms: `system.read`

Detailed (admin-only) version of the public `/health` endpoint:

```json
{
  "data": {
    "status": "ok",
    "uptime": 81234,
    "version": "1.4.2",
    "commit": "abc123",
    "checks": {
      "db":         { "status": "ok",  "latencyMs": 8 },
      "redis":      { "status": "ok",  "latencyMs": 1 },
      "queues":     { "status": "ok",  "details": [...] },
      "s3":         { "status": "ok",  "latencyMs": 42 },
      "smtp":       { "status": "ok" },
      "providers":  { "sslcommerz": "ok", "bkash": "ok", "nagad": "degraded" }
    },
    "memory": { "rssMb": 412, "heapUsedMb": 198 }
  }
}
```

### Jobs / queues

#### `GET /system/jobs/queues`

```json
{
  "data": [
    { "name": "EMAIL", "waiting": 3, "active": 1, "completed": 12480, "failed": 2, "delayed": 0 },
    { "name": "NOTIFICATION", "waiting": 0, "active": 0, ... },
    ...
  ]
}
```

#### `GET /system/jobs/queues/:name/jobs?status=failed&page=1`

`status` ∈ `waiting | active | completed | failed | delayed`.

#### `GET /system/jobs/queues/:name/jobs/:jobId`

Full job payload incl. `attemptsMade`, `failedReason`, `stacktrace`.

#### `POST /system/jobs/queues/:name/jobs/:jobId/retry`
#### `POST /system/jobs/queues/:name/jobs/:jobId/remove`
#### `POST /system/jobs/queues/:name/clean`

```json
{ "status": "completed", "olderThanMs": 86400000 }
```

> Bull Board can be mounted at `/admin/jobs/board` for a richer UI; these endpoints exist so the admin SPA can render its own.

### Feature flags

| Method | Endpoint                       | Notes                                             |
| ------ | ------------------------------ | ------------------------------------------------- |
| GET    | `/system/feature-flags`        |                                                   |
| GET    | `/system/feature-flags/:key`   |                                                   |
| POST   | `/system/feature-flags`        | `{ key, description, isEnabled, rollout, audience }` |
| PATCH  | `/system/feature-flags/:key`   |                                                   |
| DELETE | `/system/feature-flags/:key`   |                                                   |

`rollout` is `0..100` (% of users), `audience` is the same segment shape as broadcast.

### Maintenance

#### `POST /system/maintenance`

🔒 Roles: `SUPER_ADMIN` only

```json
{ "enabled": true, "message": "Back at 23:00 UTC", "allowedRoles": ["SUPER_ADMIN"] }
```

When enabled, non-admin requests get `503 system/maintenance` with the message; readiness probe fails so the LB drains. `allowedRoles` lets ops keep poking at the admin during the window.

#### `POST /system/cache/flush`

🔒 Roles: `SUPER_ADMIN` only

```json
{ "key": "cms:site-settings" }       // omit to flush all (dangerous)
```

### Logs / errors

#### `GET /system/errors?range=24h`

Aggregated error counts pulled from Sentry (admin sees a summary, deep links to Sentry for the trace).

```json
{
  "data": {
    "totalEvents": 142,
    "uniqueIssues": 8,
    "topIssues": [
      { "fingerprint": "...", "title": "TypeError: ...", "count": 42, "lastSeen": "...", "sentryUrl": "https://sentry.io/..." }
    ]
  }
}
```

---

## 18. Reports (/reports)

Used for any heavy export (users, payments, audit logs, analytics dump). The list endpoints all expose a `/export` variant that enqueues a job.

### `POST /reports`

🔒 Perms: `report.create`

```json
{
  "type": "users.export",
  "format": "csv",                     // csv | xlsx | pdf
  "filters": { "status": "ACTIVE", "createdFrom": "2026-01-01" },
  "columns": ["id","email","name","status","createdAt"]
}
```

**Response (202):**

```json
{ "data": { "jobId": "rpt_...", "status": "PENDING", "estimatedRows": 12480 } }
```

### `GET /reports`

List of the requesting admin's reports (others' reports invisible unless `SUPER_ADMIN`).

| Filter   | Values                                       |
| -------- | -------------------------------------------- |
| `status` | `PENDING`, `RUNNING`, `READY`, `FAILED`      |
| `type`   | `users.export`, `payments.export`, ...       |

### `GET /reports/:id`

```json
{
  "data": {
    "id": "rpt_...",
    "type": "users.export",
    "status": "READY",
    "downloadUrl": "https://cdn.../reports/rpt_...csv?signature=...",   // signed, 1h TTL
    "expiresAt": "...",
    "rowCount": 12480,
    "fileSize": 2480104,
    "createdAt": "...",
    "completedAt": "..."
  }
}
```

### `DELETE /reports/:id`

Removes the file from S3 and the row.

---

## 19. Integrations (/integrations)

> Maps to design §13. Manage third-party services the platform connects to (email transport, payment gateways, analytics, SMS, AI providers, social-login providers, storage / CDN, CRM).

### Provider catalogue

The set of available integrations is defined in code (`src/modules/integrations/catalogue.ts`) and seeded into a DB table so the admin can enable / disable / configure without redeploys.

```prisma
model Integration {
  id             String   @id @default(cuid())
  provider       String                          // "sslcommerz", "bkash", "smtp", "fcm", "sentry", "ga4", "twilio", "openai", "google_oauth", ...
  category       IntegrationCategory             // EMAIL / PAYMENT / SMS / PUSH / ANALYTICS / AI / OAUTH / STORAGE / CRM / WEBHOOK
  displayName    String
  status         IntegrationStatus  @default(NOT_CONNECTED)  // NOT_CONNECTED / CONNECTED / DISABLED / ERROR
  isEnabled      Boolean  @default(false)
  config         Json                            // non-secret config (region, sender name, ...)
  credentialsRef String?                         // pointer to secret in vault / KV (never store plaintext here)
  lastTestedAt   DateTime?
  lastTestStatus String?
  lastError      String?
  createdAt      DateTime @default(now())
  updatedAt      DateTime @updatedAt
  updatedBy      String?

  @@unique([provider])
  @@index([category, isEnabled])
}
```

> **Credentials never travel through API responses.** `config` returns plain JSON; the actual secrets (API key, OAuth client secret) are written to the secret store and only an opaque `credentialsRef` is kept in the row.

### `GET /integrations`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `integrations.read`

| Filter      | Values                                                            |
| ----------- | ----------------------------------------------------------------- |
| `category`  | `EMAIL`, `PAYMENT`, `SMS`, `PUSH`, `ANALYTICS`, `AI`, `OAUTH`, ...|
| `status`    | `NOT_CONNECTED`, `CONNECTED`, `DISABLED`, `ERROR`                 |
| `enabled`   | `true`/`false`                                                    |

```json
{
  "data": [
    {
      "id": "int_...",
      "provider": "sslcommerz",
      "category": "PAYMENT",
      "displayName": "SSLCommerz",
      "icon": "https://cdn.../sslcommerz.svg",
      "description": "Aggregator: cards, bKash, Nagad, Rocket, bank.",
      "status": "CONNECTED",
      "isEnabled": true,
      "config": { "store_id": "abc...", "sandbox": false, "ipnUrl": "https://api.../internal/payments/sslcommerz/ipn" },
      "lastTestedAt": "2026-04-28T08:10:00Z",
      "lastTestStatus": "ok",
      "supportedActions": ["initCheckout","verify","refund"]
    },
    {
      "id": "int_...",
      "provider": "bkash",
      "category": "PAYMENT",
      "displayName": "bKash",
      "status": "NOT_CONNECTED",
      "isEnabled": false,
      "config": null,
      "configSchema": { /* JSON-schema for the config form */ }
    }
  ]
}
```

`configSchema` is returned only for `NOT_CONNECTED` items so the frontend can render a typed config form.

### `GET /integrations/:provider`

Single integration with full schema and the masked credentials hint (e.g. `"apiKey": "•••••••• last4=4f2a"`).

### `POST /integrations/:provider/connect`

🔒 Perms: `integrations.manage`

```json
{
  "config":      { "store_id": "abc", "sandbox": false },
  "credentials": { "store_passwd": "...", "ipn_secret": "..." }
}
```

Server: writes `credentials` to the secret store, returns the row with `status: "CONNECTED"` after running the `test` action.

### `PATCH /integrations/:provider`

Partial update of `config` and/or `credentials`. Toggles `isEnabled`.

### `POST /integrations/:provider/disconnect`

Sets `status=NOT_CONNECTED`, `isEnabled=false`, and **revokes** stored credentials. Cannot disconnect an integration with active dependents (e.g. there's a `Payment` in `PENDING` for that provider) — returns `422 integration/in_use`.

### `POST /integrations/:provider/test`

Runs the provider's health-check action: ping the API, validate credentials, etc.

```json
{ "data": { "ok": true, "latencyMs": 184, "details": "Authenticated as store_id=abc" } }
```

### `GET /integrations/:provider/logs`

Paginated provider call log (last 30 days, `IntegrationCallLog` table written by `IntegrationsModule.audit()`):

```json
{
  "data": [
    { "id":"icl_...", "action":"refund", "request":{...}, "response":{...}, "status":"OK", "latencyMs":312, "createdAt":"..." }
  ]
}
```

### `GET /integrations/:provider/events`

For webhook-receiving integrations, returns the inbound event log (e.g. last SSLCommerz IPNs, last bKash callbacks). Each event links back to the `Payment` it produced.

### Per-category convenience endpoints

These wrap the generic CRUD with category-specific UX:

| Method | Endpoint                                | Notes                                                      |
| ------ | --------------------------------------- | ---------------------------------------------------------- |
| GET    | `/integrations/email/transport`         | Returns the active email provider (smtp/ses/sendgrid)      |
| POST   | `/integrations/email/transport`         | Switch transport (writes to a `system.email.transport` flag)|
| POST   | `/integrations/email/test-send`         | `{ "to": "..." }` — fires a test email                     |
| POST   | `/integrations/sms/test-send`           | `{ "to": "+8801..." }`                                     |
| POST   | `/integrations/push/test`               | `{ "userId": "...", "platform": "android" }`               |
| GET    | `/integrations/oauth/providers`         | Status of Google / Facebook / Apple OAuth                  |

---

## 20. API keys (/api-keys)

> Maps to design §14. Allows secure programmatic access by developers and internal apps. **Strictly different** from end-user JWTs — API keys belong to admins for server-to-server calls.

### Schema

```prisma
model ApiKey {
  id           String     @id @default(cuid())
  userId       String                              // owning admin
  name         String                              // "CI bot — staging"
  prefix       String                              // first 8 chars, shown in UI
  hashedKey    String     @unique                  // bcrypt of the secret
  scopes       String[]                            // ["user.read","blog.read"] — subset of perms
  rateLimit    Int        @default(60)             // requests / minute
  status       ApiKeyStatus @default(ACTIVE)       // ACTIVE / REVOKED / EXPIRED
  lastUsedAt   DateTime?
  lastUsedIp   String?
  expiresAt    DateTime?
  createdAt    DateTime   @default(now())
  revokedAt    DateTime?

  user         User       @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, status])
}
```

Secrets are **shown only once** at creation. Backend stores only the bcrypt hash + the prefix.

### Endpoints

#### `GET /api-keys`

🔒 Roles: any admin
🔒 Perms: `api_key.read` (own keys) / `api_key.read_all` (all admins')

| Filter   | Values                              |
| -------- | ----------------------------------- |
| `status` | `ACTIVE`, `REVOKED`, `EXPIRED`      |
| `userId` | only with `api_key.read_all`        |
| `scope`  | filter keys that have a given scope |

**Item:**

```json
{
  "id": "ak_...",
  "name": "CI bot — staging",
  "prefix": "sk_live_a1b2c3d4",
  "scopes": ["user.read","blog.read"],
  "rateLimit": 60,
  "status": "ACTIVE",
  "lastUsedAt": "2026-04-28T09:11:00Z",
  "lastUsedIp": "103.x.x.x",
  "expiresAt": null,
  "createdAt": "..."
}
```

#### `POST /api-keys`

🔒 Perms: `api_key.create`

```json
{
  "name": "CI bot — staging",
  "scopes": ["user.read","blog.read"],
  "rateLimit": 60,
  "expiresAt": null
}
```

**Response (201) — secret shown ONCE:**

```json
{
  "data": {
    "id": "ak_...",
    "name": "CI bot — staging",
    "prefix": "sk_live_a1b2c3d4",
    "secret": "sk_live_a1b2c3d4_x9...REDACTED_AFTER_RESPONSE",
    "scopes": ["user.read","blog.read"]
  }
}
```

The frontend MUST surface a "copy now, you won't see this again" modal.

#### `POST /api-keys/:id/regenerate`

Revokes the existing key and returns a new secret. UI requires a confirmation dialog mentioning that all integrations using the old key will break.

#### `POST /api-keys/:id/revoke`

🔒 Perms: `api_key.revoke`

Hard revoke. Status becomes `REVOKED` and any in-flight request using it gets `401 auth/api_key_revoked`.

#### `PATCH /api-keys/:id`

Edit `name`, `scopes`, `rateLimit`, `expiresAt`. **Cannot** edit the secret.

#### `GET /api-keys/:id/usage?range=24h`

```json
{
  "data": {
    "totalRequests": 4820,
    "errorRate": 0.012,
    "topEndpoints": [{ "path":"/api/v1/admin/users", "count": 1200 }],
    "rateLimitHits": 3,
    "byHour": [{ "hour":"2026-04-28T09:00:00Z", "count": 240 }]
  }
}
```

### Security rules enforced server-side

- Secret bound to a specific scope set; requests outside the scope get `403 perm/scope_denied`.
- `rateLimit` enforced by a separate Redis counter keyed on the key id (independent of user-level throttling).
- `expiresAt` checked on every request; expired keys auto-flip to `EXPIRED`.
- Keys cannot exceed the owning admin's permissions — if the admin loses a permission, all keys lose it implicitly.
- Used IPs logged to `ApiKeyAccessLog` (90-day retention) for forensic review.

---

## 21. Webhooks (/webhooks)

> Maps to design §15. **Outbound** webhooks the platform fires to admin-registered endpoints (so admins can integrate the SaaS into Slack, Zapier, internal tooling). Inbound webhooks (from payment providers) live under `/internal/payments/*` and are not exposed in the admin UI.

### Schema

```prisma
model WebhookEndpoint {
  id          String   @id @default(cuid())
  url         String                                // https endpoint
  description String?
  events      String[]                              // ["user.created", "payment.succeeded"] — or ["*"]
  secret      String                                // HMAC-SHA256 signing secret (shown once on create)
  isActive    Boolean  @default(true)
  headers     Json?                                 // optional custom headers
  createdBy   String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  deliveries  WebhookDelivery[]

  @@index([isActive])
}

model WebhookDelivery {
  id            String           @id @default(cuid())
  endpointId    String
  eventType     String                              // "user.created"
  eventId       String                              // the source event id
  payload       Json
  status        WebhookDeliveryStatus               // PENDING / SUCCEEDED / FAILED / RETRYING
  attemptsMade  Int      @default(0)
  responseCode  Int?
  responseBody  String?
  nextAttemptAt DateTime?
  createdAt     DateTime @default(now())
  completedAt   DateTime?

  endpoint      WebhookEndpoint @relation(fields: [endpointId], references: [id], onDelete: Cascade)

  @@index([endpointId, status])
  @@index([nextAttemptAt])
}
```

### Endpoints

#### `GET /webhooks`

🔒 Perms: `webhook.read`

#### `POST /webhooks`

```json
{
  "url": "https://hooks.slack.com/services/...",
  "description": "#alerts channel",
  "events": ["user.created","payment.succeeded","payment.failed"],
  "headers": { "X-Source": "saas-admin" }
}
```

**Response (201):** includes the freshly generated `secret` (shown once).

#### `PATCH /webhooks/:id` / `DELETE /webhooks/:id`

#### `POST /webhooks/:id/rotate-secret`

Generates a new HMAC secret. The old secret accepts deliveries for 60 minutes (grace period) so the consumer can roll over.

#### `POST /webhooks/:id/test`

Fires a synthetic event of the chosen type:

```json
{ "eventType": "user.created" }
→
{ "data": { "deliveryId": "wd_...", "status": "PENDING" } }
```

#### `GET /webhooks/events`

Lists the catalogue of events the platform emits:

```json
{
  "data": [
    { "type": "user.created",          "description": "Fired when a new user signs up.",   "schema": {...} },
    { "type": "user.deleted",          "description": "...",  "schema": {...} },
    { "type": "payment.succeeded",     "description": "...",  "schema": {...} },
    { "type": "payment.failed",        "description": "...",  "schema": {...} },
    { "type": "subscription.created",  "description": "...",  "schema": {...} },
    { "type": "subscription.canceled", "description": "...",  "schema": {...} },
    { "type": "blog.published",        "description": "...",  "schema": {...} },
    { "type": "comment.created",       "description": "...",  "schema": {...} },
    { "type": "ticket.opened",         "description": "...",  "schema": {...} }
  ]
}
```

#### `GET /webhooks/:id/deliveries`

Paginated delivery log. Filter `status`, `eventType`, `from`/`to`.

```json
{
  "data": [
    {
      "id": "wd_...",
      "eventType": "payment.succeeded",
      "status": "SUCCEEDED",
      "responseCode": 200,
      "attemptsMade": 1,
      "createdAt": "...",
      "completedAt": "..."
    },
    {
      "id": "wd_...",
      "eventType": "user.created",
      "status": "FAILED",
      "responseCode": 500,
      "responseBody": "Internal Server Error",
      "attemptsMade": 6,
      "nextAttemptAt": null,
      "createdAt": "..."
    }
  ]
}
```

#### `GET /webhooks/deliveries/:id`

Full delivery detail incl. request payload and response body.

#### `POST /webhooks/deliveries/:id/retry`

Manually retry a failed delivery.

### Delivery semantics

- **Retry policy:** exponential backoff at 1s / 30s / 5m / 30m / 3h / 12h (max 6 attempts).
- **Signature header:** `X-Webhook-Signature: t=<unix>,v1=<HMAC-SHA256(secret, t + "." + body)>`.
- **Timeout:** 5 s. Non-2xx → marked `FAILED`, retried per policy.
- **Ordering:** **not** guaranteed. Consumers should use `eventId` + `idempotencyKey` to deduplicate.
- **Dead-letter:** after 6 failed attempts, status stays `FAILED`; admin can manually retry from the UI for 30 days.

---

## 22. Support / tickets (/support)

> Maps to design §19. Admin manages user-submitted support tickets and feature requests. The end-user submission endpoint lives on `/web/support` and `/mobile/support`.

### Schema

```prisma
model Ticket {
  id           String        @id @default(cuid())
  userId       String?                              // null for anonymous web form
  email        String?                              // captured for anonymous
  subject      String
  body         String
  category     TicketCategory                        // GENERAL / BILLING / TECHNICAL / FEATURE_REQUEST / BUG
  priority     TicketPriority @default(NORMAL)       // LOW / NORMAL / HIGH / URGENT
  status       TicketStatus   @default(OPEN)         // OPEN / PENDING / RESOLVED / CLOSED
  assigneeId   String?                              // admin user id
  tags         String[]
  attachments  Json[]                               // [{ mediaId, filename, size }]
  firstResponseAt DateTime?                         // SLA tracking
  resolvedAt   DateTime?
  closedAt     DateTime?
  createdAt    DateTime      @default(now())
  updatedAt    DateTime      @updatedAt

  user         User?         @relation(fields: [userId], references: [id], onDelete: SetNull)
  messages     TicketMessage[]

  @@index([status, priority])
  @@index([assigneeId, status])
  @@index([userId])
}

model TicketMessage {
  id           String   @id @default(cuid())
  ticketId     String
  authorType   AuthorType                          // USER / ADMIN / SYSTEM
  authorId     String?
  body         String
  attachments  Json[]
  isInternal   Boolean  @default(false)            // admin-only note
  createdAt    DateTime @default(now())

  ticket       Ticket   @relation(fields: [ticketId], references: [id], onDelete: Cascade)

  @@index([ticketId])
}
```

### Endpoints

#### `GET /support/tickets`

🔒 Perms: `ticket.read`

| Filter        | Values                                                           |
| ------------- | ---------------------------------------------------------------- |
| `status`      | `OPEN`, `PENDING`, `RESOLVED`, `CLOSED`                          |
| `priority`    | `LOW`, `NORMAL`, `HIGH`, `URGENT`                                |
| `category`    | as enum                                                          |
| `assigneeId`  | admin id, or `unassigned`, or `me`                               |
| `userId`      | end user                                                         |
| `tag`         | comma-separated                                                  |
| `from`/`to`   | createdAt range                                                  |
| `slaBreached` | `true` to filter SLA-breaching open tickets                      |
| `search`      | subject + body                                                   |

#### `GET /support/tickets/:id`

Full ticket with `messages`, `user`, `assignee`, `relatedTickets` (same user, last 5).

#### `POST /support/tickets`

Admin can open a ticket on behalf of a user (e.g. phoned-in support).

```json
{
  "userId": "usr_...",
  "subject": "Cannot complete bKash payment",
  "body": "Customer called: PIN error.",
  "category": "BILLING",
  "priority": "HIGH",
  "tags": ["bkash","payment_failed"]
}
```

#### `PATCH /support/tickets/:id`

Edit subject/category/priority/tags (not body — that's history).

#### `POST /support/tickets/:id/assign`

```json
{ "assigneeId": "usr_admin_..." }   // or null to unassign
```

#### `POST /support/tickets/:id/messages`

```json
{ "body": "Please share a screenshot of the error.", "attachments": ["med_..."], "isInternal": false }
```

`isInternal: true` writes a private admin-only note (visible to admins, not the user).

#### `POST /support/tickets/:id/status`

```json
{ "status": "RESOLVED", "resolution": "Refunded BDT 499 via bKash, closed." }
```

#### `POST /support/tickets/:id/merge`

Merges into another ticket (used when a user opens duplicates).

```json
{ "targetTicketId": "tic_..." }
```

#### `GET /support/stats?range=30d`

```json
{
  "data": {
    "open": 14,
    "pending": 6,
    "resolved": 82,
    "avgFirstResponseMinutes": 38,
    "avgResolutionHours": 7.2,
    "byCategory":  [{ "category": "BILLING", "count": 32 }],
    "byPriority":  [{ "priority": "HIGH", "count": 9 }],
    "byAssignee":  [{ "assigneeId": "usr_...", "name": "Karim", "open": 4, "resolved": 18 }],
    "slaBreached": 2
  }
}
```

#### `POST /support/tickets/bulk-close`, `bulk-assign`, `bulk-tag`

#### `POST /support/tickets/:id/escalate`

```json
{ "reason": "Customer threatened chargeback" }
```

Bumps priority to `URGENT`, notifies on-call admin via push + email.

---

## 23. Custom fields (/custom-fields)

> Maps to design §25. Lets admins define extra typed fields on built-in resources (User, Blog, Ticket) without code changes — useful for tagging, segmentation, internal CRM data.

### Schema

```prisma
model CustomFieldDefinition {
  id          String        @id @default(cuid())
  resource    CustomFieldResource                   // USER / BLOG / TICKET / PAYMENT
  key         String                                // "company_name" — snake_case, unique per resource
  label       String                                // "Company name"
  type        CustomFieldType                       // TEXT / NUMBER / BOOLEAN / DATE / SELECT / MULTISELECT / URL / EMAIL
  options     Json?                                 // for SELECT/MULTISELECT: ["small","medium","large"]
  isRequired  Boolean  @default(false)
  isSearchable Boolean  @default(false)
  visibility  FieldVisibility @default(ADMIN_ONLY)  // ADMIN_ONLY / READABLE_BY_USER / EDITABLE_BY_USER
  position    Int      @default(0)
  isActive    Boolean  @default(true)
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt

  values      CustomFieldValue[]

  @@unique([resource, key])
}

model CustomFieldValue {
  id           String   @id @default(cuid())
  definitionId String
  resource     CustomFieldResource
  resourceId   String
  value        Json                                  // typed JSON: string / number / boolean / array
  updatedBy    String?
  updatedAt    DateTime @updatedAt

  definition   CustomFieldDefinition @relation(fields: [definitionId], references: [id], onDelete: Cascade)

  @@unique([definitionId, resourceId])
  @@index([resource, resourceId])
}
```

### Endpoints

#### `GET /custom-fields?resource=USER`

🔒 Perms: `custom_field.read`

```json
{
  "data": [
    { "id":"cf_...", "resource":"USER", "key":"company_name", "label":"Company name", "type":"TEXT", "isRequired":false, "isSearchable":true, "position":1, "isActive":true }
  ]
}
```

#### `POST /custom-fields`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `custom_field.manage`

```json
{
  "resource": "USER",
  "key": "company_size",
  "label": "Company size",
  "type": "SELECT",
  "options": ["1-10","11-50","51-200","200+"],
  "isRequired": false,
  "visibility": "EDITABLE_BY_USER"
}
```

Server validates `key` is unique per resource and matches `[a-z][a-z0-9_]{0,40}`.

#### `PATCH /custom-fields/:id`

Cannot change `type` after a value exists (data-integrity rule). Returns `422 custom_field/type_locked`.

#### `POST /custom-fields/reorder`

```json
{ "resource": "USER", "ids": ["cf_a","cf_b","cf_c"] }
```

#### `DELETE /custom-fields/:id`

Cascades all `CustomFieldValue` rows; requires confirmation header `X-Confirm: delete-with-data`.

### Reading / writing values

Values are accessed via the parent resource:

```
GET   /users/:id?include=customFields    → response includes "customFields": { "company_name": "Acme", "company_size": "11-50" }
PATCH /users/:id  body: { "customFields": { "company_name": "Acme Ltd." } }
```

Search by custom field (only when `isSearchable: true`):

```
GET /users?customField[company_size]=11-50&customField[company_name]=acme
```

---

## 24. Import / export (/data)

> Maps to design §26. Centralized data-portability surface. Uses the same job pattern as `/reports` (§18) but with **import** validation and column mapping.

### Exports

#### `POST /data/exports`

🔒 Perms: `data.export`

```json
{
  "resource": "users",
  "format": "csv",                      // csv | xlsx | json
  "filters": { "status": "ACTIVE", "createdFrom": "2026-01-01" },
  "columns": ["id","email","name","plan","country","createdAt"],
  "withCustomFields": true
}
```

**Response (202):** `{ jobId, estimatedRows }`. Identical to `/reports`.

Supported `resource` values: `users`, `payments`, `subscriptions`, `audit-logs`, `blogs`, `tickets`, `media`.

#### `GET /data/exports` / `GET /data/exports/:id`

Same shape as `/reports`.

### Imports

#### `POST /data/imports/upload`

Multipart upload of the source file. Returns a parsed preview:

```json
{
  "data": {
    "uploadId": "imp_...",
    "columns": ["Email","Full Name","Country"],
    "sampleRows": [
      ["karim@example.com","Karim Hossain","BD"],
      ["...","...","..."]
    ],
    "rowCount": 4820
  }
}
```

#### `POST /data/imports/:uploadId/validate`

```json
{
  "resource": "users",
  "mapping": {
    "email":   "Email",
    "name":    "Full Name",
    "country": "Country"
  },
  "options": { "onConflict": "skip" }   // skip | update | error
}
```

**Response:**

```json
{
  "data": {
    "validRows": 4742,
    "invalidRows": 78,
    "errors": [
      { "row": 12, "field": "email", "code": "invalid_email", "value": "not-an-email" },
      { "row": 47, "field": "email", "code": "duplicate",     "value": "karim@example.com" }
    ]
  }
}
```

Frontend shows the validation report; admin can download the rejected rows as CSV from `GET /data/imports/:uploadId/errors.csv`.

#### `POST /data/imports/:uploadId/start`

🔒 Perms: `data.import`

Confirms the import — server enqueues a `dataImport` job; response is `{ jobId, status: "PENDING" }`.

#### `GET /data/imports/:uploadId`

Job status + final report:

```json
{
  "data": {
    "id": "imp_...",
    "resource": "users",
    "status": "COMPLETED",
    "totalRows": 4820,
    "imported": 4742,
    "skipped": 70,
    "failed": 8,
    "errorReportUrl": "https://cdn.../imports/imp_...errors.csv?signature=...",
    "completedAt": "..."
  }
}
```

### Scheduled exports

#### `POST /data/schedules`

```json
{
  "name": "Weekly users export",
  "resource": "users",
  "format": "csv",
  "filters": {...},
  "cron": "0 9 * * 1",                 // every Monday 09:00
  "deliveryEmails": ["ops@yourdomain.com"]
}
```

The `BillingProcessor`-style cron runs the job on schedule and emails the signed download URL.

`GET /data/schedules`, `PATCH /data/schedules/:id`, `DELETE /data/schedules/:id`, `POST /data/schedules/:id/run-now`.

---

## 25. Admin settings (/settings)

> Maps to design §16-18. The currently-authenticated admin's own profile + preferences. Extends `/me` (§3) with structured tabs the design calls for.

### Tab layout

| Frontend tab     | Endpoint group                                           |
| ---------------- | -------------------------------------------------------- |
| Profile          | `GET/PATCH /settings/profile`                            |
| Account          | `GET /settings/account` (email, plan, danger zone)       |
| Security         | `/settings/security/*`                                   |
| Appearance       | `GET/PATCH /settings/appearance`                         |
| Preferences      | `GET/PATCH /settings/preferences`                        |
| Notifications    | `GET/PATCH /settings/notifications`                      |
| Language         | covered in `/settings/preferences`                       |
| Data & privacy   | `/settings/privacy/*`                                    |
| API / developer  | re-uses `/api-keys` (§20)                                |

### `GET /settings/profile` / `PATCH /settings/profile`

```json
{
  "data": {
    "name": "Ariful Islam",
    "phone": "+8801...",
    "avatar": "https://cdn.../avatar.webp",
    "timezone": "Asia/Dhaka",
    "language": "en"
  }
}
```

### `GET /settings/account`

```json
{
  "data": {
    "email": "admin@example.com",
    "isEmailVerified": true,
    "role": "SUPER_ADMIN",
    "createdAt": "...",
    "lastLoginAt": "..."
  }
}
```

### `POST /settings/account/email`

Two-step email change:

```json
{ "newEmail": "new@example.com" }
→ { "data": { "verificationSent": true } }
```

A verification link is mailed to the new address. Confirming via the link calls `POST /settings/account/email/confirm` with the token (web-only, not exposed to admin SPA directly).

### `POST /settings/account/delete`

🔒 Roles: NOT `SUPER_ADMIN` (the last super-admin cannot self-delete; server checks count and returns `422 user/last_super_admin`).

```json
{ "password": "...", "reason": "Leaving company" }
```

### Security

#### `GET /settings/security`

```json
{
  "data": {
    "isTwoFactorEnabled": true,
    "twoFactorMethod": "EMAIL",          // EMAIL / TOTP / both later
    "recoveryCodesGenerated": true,
    "recoveryCodesRemaining": 7,
    "passwordChangedAt": "...",
    "suspiciousLoginAlerts": true
  }
}
```

#### `POST /settings/security/password`

```json
{ "currentPassword": "...", "newPassword": "..." }
```

#### `POST /settings/security/2fa/enable` (TOTP)

```json
→ {
  "data": {
    "secret": "JBSWY3DPEHPK3PXP",
    "qrCodeUrl": "data:image/png;base64,..."
  }
}
```

#### `POST /settings/security/2fa/confirm`

```json
{ "code": "918273" }
```

Activates TOTP, returns `recoveryCodes: ["abc-def-ghi", ...]` (10 codes, shown once).

#### `POST /settings/security/2fa/disable`

#### `POST /settings/security/recovery-codes/regenerate`

Invalidates old codes; returns a fresh batch.

#### `GET /settings/security/sessions`

Same as `GET /auth/sessions` (§2) but framed for the security tab.

#### `GET /settings/security/login-history?page=1`

Last 50 entries from `LoginHistory`.

#### `PATCH /settings/security/alerts`

```json
{ "suspiciousLoginAlerts": true, "newDeviceAlerts": true }
```

### Appearance

#### `GET /settings/appearance` / `PATCH /settings/appearance`

```json
{
  "data": {
    "theme": "system",                   // light | dark | system
    "sidebarDensity": "comfortable",     // compact | comfortable
    "tableDensity": "comfortable",       // compact | comfortable
    "dateFormat": "DD MMM YYYY",
    "timeFormat": "12h",                 // 12h | 24h
    "currencyDisplay": "code"            // code | symbol  ("BDT 499" vs "৳499")
  }
}
```

These preferences are stored on the admin's `User` row in a `preferences` JSON column (no separate model).

### Preferences (locale + timezone)

#### `GET /settings/preferences` / `PATCH /settings/preferences`

```json
{ "language": "bn", "timezone": "Asia/Dhaka", "weekStartsOn": "saturday" }
```

### Notifications

#### `GET /settings/notifications` / `PATCH /settings/notifications`

Per-channel toggles for the admin's own alerts:

```json
{
  "data": {
    "channels": {
      "email":  { "enabled": true,  "digestFrequency": "DAILY" },
      "in_app": { "enabled": true },
      "push":   { "enabled": false }
    },
    "topics": {
      "system_alerts":   { "email": true,  "in_app": true,  "push": true },
      "queue_failures":  { "email": false, "in_app": true,  "push": false },
      "broadcast_status":{ "email": false, "in_app": true,  "push": false },
      "ticket_assigned": { "email": true,  "in_app": true,  "push": true  }
    },
    "quietHours": { "enabled": true, "from": "22:00", "to": "07:00", "timezone": "Asia/Dhaka" }
  }
}
```

### Data & privacy

#### `POST /settings/privacy/export-my-data`

GDPR-style "give me all my data" request. Returns `{ jobId }`; result is a ZIP delivered by email when ready.

#### `POST /settings/privacy/erase-my-data`

Initiates the 30-day account-erasure window (similar to `DELETE /users/:id` but admin-self).

---

## 26. Help center / docs (/docs)

> Maps to design §20. Read-only reference articles surfaced inside the admin SPA. Lives in a dedicated module (separate from public `/blogs`) because the audience and styling differ.

### Schema

```prisma
model HelpArticle {
  id          String   @id @default(cuid())
  slug        String   @unique
  title       String
  body        String                                 // markdown
  category    String                                 // "Getting started", "Billing", ...
  tags        String[]
  audience    HelpAudience  @default(ADMIN)          // ADMIN / END_USER / BOTH
  isPublished Boolean  @default(false)
  position    Int      @default(0)
  views       Int      @default(0)
  helpfulYes  Int      @default(0)
  helpfulNo   Int      @default(0)
  authorId    String
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  publishedAt DateTime?

  @@index([category, isPublished])
}
```

### Read endpoints (consumed by every admin)

| Method | Endpoint                       | Notes                                              |
| ------ | ------------------------------ | -------------------------------------------------- |
| GET    | `/docs/categories`             | distinct categories with article counts            |
| GET    | `/docs/articles`               | filter `category`, `tag`, `search` (full-text)     |
| GET    | `/docs/articles/:slug`         | increments `views`; returns related articles       |
| POST   | `/docs/articles/:slug/helpful` | `{ "helpful": true }`                              |
| GET    | `/docs/search?q=`              | dedicated search endpoint (faster than full list)  |

### Authoring endpoints

🔒 Roles: `SUPER_ADMIN`, `ADMIN`, `EDITOR`
🔒 Perms: `docs.write`

| Method | Endpoint                        | Notes                          |
| ------ | ------------------------------- | ------------------------------ |
| POST   | `/docs/articles`                |                                |
| PATCH  | `/docs/articles/:id`            |                                |
| POST   | `/docs/articles/:id/publish`    |                                |
| POST   | `/docs/articles/:id/unpublish`  |                                |
| DELETE | `/docs/articles/:id`            |                                |

---

## 27. Global search (/search)

> Maps to design §27. The Cmd+K palette. Returns mixed results across resources, ranked.

### `GET /search?q=karim&limit=10`

🔒 Roles: any admin
🔒 Perms: each result respects per-resource read perms

Server queries multiple resources in parallel (Postgres full-text + ILIKE on indexed columns) and returns a unified shape:

```json
{
  "data": {
    "query": "karim",
    "took": 38,
    "results": [
      { "type": "user",        "id": "usr_...", "title": "Karim Hossain",  "subtitle": "karim@example.com",        "href": "/users/usr_...",    "score": 0.91 },
      { "type": "ticket",      "id": "tic_...", "title": "TIC-1240",       "subtitle": "Cannot complete bKash...", "href": "/support/tic_...",  "score": 0.78 },
      { "type": "payment",     "id": "pay_...", "title": "BDT 499",        "subtitle": "Karim · bkash · 27 Apr",   "href": "/payments/pay_...", "score": 0.66 },
      { "type": "blog",        "id": "blog_...","title": "How Karim built…","subtitle": "by Karim · 14 Mar",        "href": "/content/blogs/...","score": 0.51 },
      { "type": "audit_log",   "id": "al_...",  "title": "user.suspend",   "subtitle": "Karim suspended by you",   "href": "/audit-logs/al_...","score": 0.42 }
    ],
    "groupedBy": {
      "user":     2,
      "ticket":   1,
      "payment":  3,
      "blog":     2,
      "audit_log":2
    }
  }
}
```

### `GET /search/suggestions?q=ka`

Autocomplete for the search bar — returns up to 5 hot matches (typically users + tickets) with no full result set.

### `GET /search/recent`

Per-admin recent searches (stored in Redis, TTL 30 days, max 20).

### `POST /search/recent` (`{ q }`) / `DELETE /search/recent`

The frontend calls these on each successful search and on "clear history".

### Configurable scope

Frontend sends `&scope=user,ticket` to limit to specific resource types. Default: all resources the admin has read permission for.

---

## 28. Team members (/team)

> Maps to design §24. **For a B2C platform with no organizations, "team" = internal admin staff** (super-admins, admins, moderators, support, editors). This is simply a filtered, role-aware view over `/users`. The endpoint exists as a convenience so the frontend can render a focused "Team" page without re-implementing user filters.

### `GET /team`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `team.read`

Server-side equivalent of `GET /users?role=in:[SUPER_ADMIN,ADMIN,MODERATOR,SUPPORT,EDITOR]`. Returns the same user shape as §5 plus team-relevant aggregates:

```json
{
  "data": [
    {
      "id": "usr_...",
      "name": "Karim",
      "email": "karim@yourdomain.com",
      "role": "MODERATOR",
      "lastActiveAt": "...",
      "inviteStatus": "ACCEPTED",         // PENDING / ACCEPTED / EXPIRED
      "invitedBy": { "id": "...", "name": "Ariful" },
      "joinedAt": "..."
    }
  ]
}
```

### Invites

#### `POST /team/invite`

🔒 Roles: `SUPER_ADMIN`, `ADMIN`
🔒 Perms: `team.invite`

```json
{ "email": "karim@yourdomain.com", "role": "MODERATOR" }
```

Sends an invite email with a one-time signup link. Pending invites are stored in a `TeamInvite` table with `expiresAt = +7 days`.

#### `GET /team/invites?status=PENDING`

#### `POST /team/invites/:id/resend`

#### `DELETE /team/invites/:id`

Revokes a pending invite.

### `POST /team/:id/change-role`

Same as `/users/:id/role` but with `team.role.assign` permission and a hard rule: `MODERATOR`/`SUPPORT`/`EDITOR` can never be promoted to `SUPER_ADMIN` here — that requires the dedicated super-admin promotion flow with two-person confirmation (returns `403 perm/super_admin_promotion_blocked`).

### `DELETE /team/:id`

Demotes the user back to `USER` role and revokes all admin sessions. Does **not** delete the underlying user account.

---

## 29. WebSocket channels

The admin SPA connects to the same Socket.IO gateway as user-facing apps. Cookie auth is used; the server identifies admins by JWT and scopes channel access by role.

| Channel                    | Auth required             | Payload                                                    |
| -------------------------- | ------------------------- | ---------------------------------------------------------- |
| `admin:dashboard:metrics`  | any admin                 | live KPI ticks (every 30 s)                                |
| `admin:queue:health`       | `system.read`             | `{ name, waiting, active, failed }` on change              |
| `admin:audit:stream`       | `audit.read`              | new `AuditLogEntry` rows in real time                      |
| `admin:errors`             | `system.read`             | new Sentry issue events                                    |
| `admin:notifications`      | any admin                 | personal admin notifications (report ready, alerts)        |
| `admin:broadcast:status`   | `notification.broadcast`  | progress of an in-flight broadcast (`sent / total`)        |
| `admin:tickets:new`        | `ticket.read`             | new ticket created / SLA breach alert                      |
| `admin:tickets:assigned`   | any admin                 | ticket assigned to me                                      |
| `admin:webhooks:delivery`  | `webhook.read`            | webhook delivery status changes                            |
| `admin:imports:progress`   | `data.import`             | import job progress (`processed / total`)                  |
| `admin:integrations:health`| `integrations.read`       | integration status changes (e.g. bKash failing)            |

Client subscribes:

```ts
socket.emit('admin:subscribe', { channels: ['admin:dashboard:metrics', 'admin:queue:health'] });
socket.on('admin:dashboard:metrics', (payload) => updateCards(payload));
```

---

## 30. Error code catalogue

Stable, machine-readable. Frontend maps these to localized strings; do **not** show raw `error.message` to end users.

### Auth (`auth/*`)

| Code                          | HTTP | Meaning                                          |
| ----------------------------- | ---- | ------------------------------------------------ |
| `auth/invalid_credentials`    | 401  | Email/password wrong                             |
| `auth/account_blocked`        | 403  | `User.status = BLOCKED`                          |
| `auth/email_not_verified`     | 403  |                                                  |
| `auth/2fa_required`           | 401  | Login succeeded; OTP needed                      |
| `auth/2fa_invalid`            | 401  | OTP wrong or expired                             |
| `auth/2fa_required_for_role`  | 422  | Cannot disable 2FA for SUPER_ADMIN               |
| `auth/role_denied`            | 403  | Regular user attempted admin login               |
| `auth/refresh_reuse`          | 401  | Old refresh token replayed → all sessions revoked|
| `auth/session_expired`        | 401  |                                                  |

### Authorization (`perm/*`)

| Code                       | HTTP | Meaning                                 |
| -------------------------- | ---- | --------------------------------------- |
| `perm/forbidden`           | 403  | Role/permission insufficient            |
| `perm/role_immutable`      | 422  | Trying to edit a built-in role's name   |

### User (`user/*`)

`user/not_found` (404) · `user/email_taken` (409) · `user/already_suspended` (409) · `user/already_active` (409) · `user/cannot_delete_self` (422) · `user/cannot_demote_super_admin` (422)

### Content (`blog/*`, `category/*`, `tag/*`, `comment/*`)

`blog/not_found` (404) · `blog/slug_taken` (409) · `blog/invalid_status_transition` (422) · `category/in_use` (422) · `category/circular_parent` (422) · `tag/not_found` (404) · `comment/not_found` (404)

### Media (`media/*`)

`media/not_found` (404) · `media/scan_pending` (409 — file blocked until scan completes) · `media/scan_infected` (422) · `media/quota_exceeded` (422) · `media/invalid_mime` (400)

### Payments (`payment/*`, `subscription/*`, `plan/*`, `refund/*`)

`payment/not_found` (404) · `payment/already_refunded` (409) · `payment/refund_amount_exceeds` (422) · `payment/provider_unreachable` (502) · `payment/signature_invalid` (400) · `payment/duplicate` (409 — provider+ref already exists) · `subscription/not_found` (404) · `subscription/already_canceled` (409) · `plan/not_found` (404) · `plan/in_use` (422) · `refund/not_found` (404)

### CMS (`cms/*`)

`cms/page_slug_taken` (409) · `cms/redirect_loop` (422) · `cms/redirect_duplicate_from` (409)

### System (`system/*`)

`system/maintenance` (503) · `system/queue_unavailable` (503) · `system/job_not_found` (404)

### Integrations (`integration/*`)

`integration/not_found` (404) · `integration/in_use` (422) · `integration/credentials_invalid` (400) · `integration/test_failed` (502) · `integration/already_connected` (409)

### API keys (`api_key/*`)

`api_key/not_found` (404) · `api_key/revoked` (401) · `api_key/expired` (401) · `api_key/scope_denied` (403) · `api_key/rate_limit_exceeded` (429)

### Webhooks (`webhook/*`)

`webhook/not_found` (404) · `webhook/event_unknown` (400) · `webhook/delivery_not_found` (404) · `webhook/test_timeout` (504)

### Tickets (`ticket/*`)

`ticket/not_found` (404) · `ticket/already_closed` (409) · `ticket/cannot_merge_into_self` (422) · `ticket/sla_breach` (200 — soft warning, surfaced in `meta`)

### Custom fields (`custom_field/*`)

`custom_field/not_found` (404) · `custom_field/key_taken` (409) · `custom_field/type_locked` (422) · `custom_field/required_missing` (400)

### Data import / export (`data/*`)

`data/upload_too_large` (413) · `data/invalid_format` (400) · `data/mapping_invalid` (400) · `data/import_partial` (200 — partial success surfaced in body) · `data/schedule_invalid_cron` (400)

### Coupons (`coupon/*`)

`coupon/not_found` (404) · `coupon/expired` (422) · `coupon/redeemed_max` (422) · `coupon/in_use` (422) · `coupon/not_applicable` (422)

### Team (`team/*`)

`team/invite_expired` (410) · `team/invite_already_accepted` (409) · `team/last_super_admin` (422) · `team/super_admin_promotion_blocked` (403)

### Validation / generic

`validation/failed` (400 — `error.details: [{ field, code, message }]`) · `rate_limited` (429 — `error.details: { retryAfter: 30 }`) · `internal` (500 — generic; check `requestId` in Sentry)

---

## Appendix A — Common headers

| Header              | Direction | Purpose                                                  |
| ------------------- | --------- | -------------------------------------------------------- |
| `Authorization`     | request   | `Bearer <jwt>` (alternative to cookie)                   |
| `Idempotency-Key`   | request   | Replay protection on POSTs                               |
| `Accept-Language`   | request   | Drives translated emails / notifications                 |
| `X-Request-Id`      | request   | Optional client-generated trace id                       |
| `X-Request-Id`      | response  | Always set by server (echoed if client sent one)         |
| `X-RateLimit-*`     | response  | `Limit`, `Remaining`, `Reset` per the throttler          |
| `X-Total-Count`     | response  | Same as `meta.total` (for clients that prefer headers)   |
| `Cache-Control`     | response  | `no-store` on admin endpoints by default                 |

## Appendix B — OpenAPI / Swagger

A live spec is generated at `/api/docs/admin` (development only). Production exposes the spec JSON behind admin auth at `/api/docs/admin-json`. Use it for client codegen.

## Appendix C — Versioning policy

- Admin endpoints follow URI versioning: `/api/v1/admin/*`.
- Breaking changes ship as `/api/v2/admin/*`; the previous version stays for ≥ 30 days.
- Non-breaking additions (new optional fields, new endpoints) ship without a version bump; the changelog notes them.
- Renaming a field → expand-and-contract: add the new name, deprecate the old in the response for one minor version, then drop.
