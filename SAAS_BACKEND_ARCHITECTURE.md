# SaaS Backend Starter Kit — Production Architecture

**Repo:** `sass-backend-stater-kit` (NestJS 11 + Prisma 7 + PostgreSQL + Redis + BullMQ)
**Model:** **B2C** — `User` is the unit of ownership. No organizations / workspaces / teams.
**Payments:** Bangladesh-first (SSLCommerz, bKash, Nagad). No Stripe.
**Goal:** A reusable, production-ready SaaS backend that powers **three separate clients** off the same API:

| Client                | Surface             | Auth model                                          | Notes                                |
| --------------------- | ------------------- | --------------------------------------------------- | ------------------------------------ |
| 🛠️ Admin Dashboard   | `/api/v1/admin/*`   | JWT (cookie) + RBAC + IP allowlist (optional)       | Operator / staff / super-admin       |
| 🌐 Public Web App     | `/api/v1/web/*`     | JWT (cookie, SameSite=Lax) + CSRF                   | End-user web (SSR/SPA), session cart |
| 📱 Flutter Mobile App | `/api/v1/mobile/*`  | JWT (Bearer) + refresh-token rotation + device id   | Push (FCM/APNs), offline-friendly    |
| 🔒 Internal/Webhooks  | `/api/v1/internal/*`| Provider signature / queue worker / cron token      | No public surface                    |

> Public read-only resources (e.g. blog by slug, sitemap, robots.txt) live under `/api/v1/public/*` and are reachable from any client.

---

## Table of Contents

1. [Audit of current code](#1-audit-of-current-code)
2. [Target architecture](#2-target-architecture)
3. [API surface separation](#3-api-surface-separation)
4. [Data ownership model (B2C)](#4-data-ownership-model-b2c)
5. [Auth & authorization](#5-auth--authorization)
6. [Admin dashboard design system](#6-admin-dashboard-design-system)
7. [Mobile (Flutter) layer](#7-mobile-flutter-layer)
8. [Web app layer](#8-web-app-layer)
9. [Payments & subscriptions (Bangladesh)](#9-payments--subscriptions-bangladesh)
10. [Notifications & realtime](#10-notifications--realtime)
11. [Files, media & CDN](#11-files-media--cdn)
12. [Observability, security, ops](#12-observability-security-ops)
13. [Target folder structure](#13-target-folder-structure)
14. [Refactor roadmap (phased)](#14-refactor-roadmap-phased)
15. [Feature checklist (✅ have / ⚠️ partial / ❌ missing)](#15-feature-checklist)

---

## 1. Audit of current code

### 1.1 What exists today (✅ keep)

- **NestJS 11** modular layout with Pino logger, Helmet, compression, cookie-parser, gzip.
- **URI versioning** enabled (`/api/v1` default) — `src/main.ts:42-45`.
- **Auth**: email+password, Google/Facebook/Apple OAuth strategies, JWT access + refresh, OTP (2FA / email verify / password reset), `LoginHistory` audit — `src/auth/`.
- **RBAC**: `Role`, `Permission`, `RolePermission`, `UserRole` models, `RolesGuard`, `PermissionsGuard`, role/perm cache (60s) — `src/common/guards/`.
- **Prisma** schema (PostgreSQL) with soft deletes on `User`, `Blog`, `BlogComment`, indexes on hot columns, `AuditLog` JSON diffs.
- **CMS / Blog / Category** (admin-managed): nested comments, scheduled publish, SEO meta (OG, Twitter Card, schema.org), tags, view tracking, sitemap/robots/RSS.
- **Queues** (BullMQ): `EMAIL`, `NOTIFICATION`, `ANALYTICS` with processors.
- **WebSockets**: `notification.gateway.ts` + Redis pub/sub fan-out.
- **Uploads**: S3 + local-storage hybrid, `Media` model, presigned URLs.
- **Analytics**: GA4 Measurement Protocol + Facebook Conversions API (server-side), `@TrackEvent` decorator.
- **Health**: `/health`, `/health/liveness`, `/health/readiness` (k8s probes).
- **Validation**: Zod env validation, Zod pipes, class-validator DTOs.
- **Sentry**, global exception filter (Prisma error mapping), correlation-id interceptor.
- **DevX**: Husky + lint-staged + Prettier + ESLint, Dockerfile (multistage), docker-compose with Postgres + Redis Stack.

### 1.2 What's wrong / weak (⚠️ refactor)

- **No client separation.** All controllers share one prefix; the same `/blog` endpoint serves browser, admin and (presumably) Flutter. Admin routes mix `/admin/cms`, `/api/admin/*`, `/admin/cms` → inconsistent. **The first refactor.**
- **Admin module is a giant.** `src/admin/controllers/` mixes users, blogs, dashboard, media, roles, system, cms-settings — should be split per resource and live behind one consistent prefix.
- **Versioning declared but rarely used.** Only `analytics.controller.ts:17` opts in. Everything else implicit.
- **Stripe fields on `User` are dead weight** — no service, no webhook, no plan/subscription tables. **And Stripe doesn't onboard Bangladeshi merchants** → drop the fields entirely, design around SSLCommerz / bKash / Nagad. See §9.
- **No FCM / APNs.** Flutter cannot receive background push.
- **No device session table.** Refresh tokens not bound to device → can't selectively revoke.
- **No real tests** — every `*.spec.ts` is the Nest CLI stub.
- **No CI/CD, no k8s manifests, no `.github/workflows/`.**
- **`README.DEV.md`, `ANALYTICS_SETUP.md` referenced from `README.md` are missing.**
- **`SiteSettings`/`SEOSettings` are singleton rows** (`id` hardcoded) — fine for B2C (one app config), but should be cached aggressively since they're read on nearly every page.
- **Permissions are strings everywhere** with no central registry → typos silently deny access. Need a typed `PERMISSIONS` const.
- **`generated/` is committed.** Should be in `.gitignore` (Prisma regenerates on `postinstall`).
- **No rate-limit policy per client** — global throttler 100/60s applies to login the same as to `/api/v1/public/health`.
- **No CSRF** for cookie-auth web routes.
- **No request-id propagation to logs** (interceptor exists but not wired globally).
- **`zod` v4** — class-validator DTOs and Zod pipes co-exist. Pick one and stick.

### 1.3 Already-installed deps that are unused or under-used

`sanitize-html` (no usage found), `uuid` (Prisma cuids/ulids preferred), `@nestjs/cache-manager` registered but `CacheService` rolls its own Redis client.

---

## 2. Target architecture

```
                ┌─────────────────────────────────────────────┐
                │             Load balancer / CDN              │
                └─────────────────────────────────────────────┘
                        │              │             │
                  ┌─────▼──┐     ┌─────▼──┐    ┌─────▼──┐
                  │ Admin  │     │  Web   │    │ Mobile │
                  │  SPA   │     │ SSR/SPA│    │Flutter │
                  └────┬───┘     └────┬───┘    └────┬───┘
                       │              │             │
                       │  HTTPS  + Cookie/Bearer    │
                       └──────────────┴─────────────┘
                                      │
                          ┌───────────▼──────────────┐
                          │   NestJS API gateway     │
                          │  (this starter kit)      │
                          │                          │
                          │  /api/v1/admin/*         │
                          │  /api/v1/web/*           │
                          │  /api/v1/mobile/*        │
                          │  /api/v1/public/*        │
                          │  /api/v1/internal/*      │
                          └─┬───────┬───────┬────────┘
                            │       │       │
              ┌─────────────▼──┐ ┌──▼────┐ ┌▼─────────────┐
              │ PostgreSQL     │ │ Redis │ │ S3 / R2 / GCS│
              │ (Prisma)       │ │BullMQ │ │   + CDN      │
              │ row-level scope│ │PubSub │ │              │
              └────────────────┘ └───────┘ └──────────────┘
                            │
                ┌───────────▼─────────────┐
                │  Workers (same image)   │
                │  - EmailProcessor       │
                │  - NotificationProcessor│
                │  - AnalyticsProcessor   │
                │  - BillingProcessor     │
                │  - PushProcessor (FCM)  │
                │  - WebhookProcessor     │
                └─────────────────────────┘
                            │
                ┌───────────▼─────────────┐
                │  External services      │
                │  SSLCommerz / bKash /   │
                │  Nagad / FCM / APNs /   │
                │  SES / Sentry / GA4 /   │
                │  Meta CAPI              │
                └─────────────────────────┘
```

**Principles:**

1. **One codebase, four entry surfaces** — separated by URL prefix, not by repo. Avoids drift.
2. **B2C, user-scoped data.** `User.id` is the ownership key. No org/workspace/team concept. Authorization checks the resource's `userId` (or admin role).
3. **DTOs are per-surface.** `MobileLoginDto` ≠ `WebLoginDto` ≠ `AdminLoginDto`. Each can evolve without breaking the others.
4. **Permissions are typed constants**, never raw strings.
5. **Workers are the same Docker image** as the API, started with a different command. No second repo to maintain.
6. **Payments are abstracted behind a `PaymentProvider` interface** — SSLCommerz default, bKash/Nagad direct as alternates. Swap providers per-app via env.

---

## 3. API surface separation

### 3.1 URL prefixing strategy

| Prefix                     | Audience           | Auth                               | Throttler         | CSRF | Swagger doc        |
| -------------------------- | ------------------ | ---------------------------------- | ----------------- | ---- | ------------------ |
| `/api/v1/admin/*`          | Internal staff     | JWT cookie + RBAC                  | 200/min/user      | yes  | `/api/docs/admin`  |
| `/api/v1/web/*`            | End-user browser   | JWT cookie (SameSite=Lax) + CSRF   | 60/min/user       | yes  | `/api/docs/web`    |
| `/api/v1/mobile/*`         | Flutter app        | JWT Bearer + device-bound refresh  | 120/min/user      | no   | `/api/docs/mobile` |
| `/api/v1/public/*`         | Anyone (read-only) | None                               | 30/min/IP         | no   | `/api/docs/public` |
| `/api/v1/internal/*`       | Webhooks/cron      | Provider signature / static cron token | unlimited (auth'd) | no | hidden             |

Implemented via Nest `RouteTree` in `app.module.ts` — three feature modules per domain (`UsersAdminModule`, `UsersWebModule`, `UsersMobileModule`) reusing the **same service layer** (`UsersService`).

```ts
// Example router config (sketch)
RouterModule.register([
  { path: 'admin',  module: AdminApiModule  },
  { path: 'web',    module: WebApiModule    },
  { path: 'mobile', module: MobileApiModule },
  { path: 'public', module: PublicApiModule },
  { path: 'internal', module: InternalApiModule },
]);
```

### 3.2 Why three surfaces, not one

| Concern                   | Why it differs per surface                                                  |
| ------------------------- | --------------------------------------------------------------------------- |
| Auth token transport      | Cookie for browsers, Bearer for Flutter (no cookie store)                   |
| CSRF                      | Required for cookie auth, irrelevant for Bearer                             |
| Throttle limits           | Mobile retries on flaky network → looser; admin runs scripts → tighter      |
| DTO shape                 | Mobile wants thin payloads; admin wants joined relations + audit fields     |
| Pagination style          | Mobile = cursor (infinite scroll), admin = offset (table with page numbers) |
| Error messages            | Mobile gets translated codes; admin gets stack traces in dev                |
| File upload               | Mobile uploads via presigned URL directly to S3; admin can multipart        |
| Versioning lifecycle      | Mobile must support old app versions for months; admin can break weekly     |

### 3.3 Versioning policy

- **All controllers MUST set `version: '1'` explicitly** (lint rule). Default fallback removed.
- **Mobile breaking changes** → bump to `v2` and keep `v1` for ≥ 90 days (force-upgrade banner sent via `/api/v1/mobile/app/version`).
- **Admin/web** can change with frontend deploy; no version freeze required.

---

## 4. Data ownership model (B2C)

### 4.1 Decision: **`User` is the unit of ownership**

This is a B2C platform. There are no organizations, workspaces, teams, or shared accounts. Every row is owned by exactly one `User` (or is global content owned by an admin / the platform itself).

**Why this matters:**

- No `organizationId` column anywhere — simpler schema, simpler queries, simpler mental model.
- No tenant middleware / Prisma extension / RLS layer to maintain.
- Authorization is a single rule: *can this user see/mutate this resource?*
- Cheaper to operate, faster to ship the first 5 SaaS apps from this kit.
- If a future app turns out to need teams, that's a forked variant — not the default.

### 4.2 Resource ownership rules

| Resource type           | Owner column         | Access rule (non-admin)                      |
| ----------------------- | -------------------- | -------------------------------------------- |
| Personal data           | `userId`             | `userId == currentUser.id`                   |
| User-generated content  | `authorId`           | author can edit/delete; everyone can read    |
| Platform/global content | `createdBy` (admin)  | everyone can read; only admins write         |
| Singleton config        | none (id = "default")| read public; write requires `cms.update` perm|

Examples mapped to the existing schema:

- `Notification.userId`, `LoginHistory.userId`, `Account.userId`, `Session.userId`, `DeviceToken.userId` — strictly private to the owner.
- `Blog.authorId`, `BlogComment.userId` — public read, owner-or-admin write.
- `Category`, `Tag`, `SiteSettings`, `SEOSettings` — admin-only writes, public reads.
- `Media.uploadedBy` — uploader or admin can delete.

### 4.3 Authorization helper

A small `OwnerGuard` covers 90 % of cases:

```ts
@UseGuards(JwtAuthGuard, OwnerGuard)
@OwnerOf('blog', 'authorId')                  // resource type + column
@Patch(':id')
update(@Param('id') id: string, @Body() dto: UpdateBlogDto, @CurrentUser() user) {
  return this.service.update(id, dto, user);
}
```

`OwnerGuard` loads the resource, compares the owner column to `currentUser.id`, and bypasses the check if the user has an admin role (`SUPER_ADMIN` / `ADMIN` / `MODERATOR`). For complex cases (e.g. comment author OR blog author can delete a comment), the service does the check explicitly.

### 4.4 Soft delete + ownership

When a user deletes their account, you have two options — pick one per resource:

- **Hard cascade** — data dies with the user (notifications, sessions, devices, drafts). Set `onDelete: Cascade` on the FK.
- **Anonymize** — keep the row, null the FK, replace public fields with "deleted user" (public blog posts, comments). Used for content that has third-party value.

Mark this in the schema explicitly so it's not a surprise:

```prisma
model Notification { userId String; user User @relation(fields: [userId], references: [id], onDelete: Cascade) }
model BlogComment  { userId String?; user User? @relation(fields: [userId], references: [id], onDelete: SetNull) }
```

---

## 5. Auth & authorization

### 5.1 Token model (post-refactor)

| Token         | Lifetime  | Storage (web)            | Storage (mobile)             | Rotated on refresh |
| ------------- | --------- | ------------------------ | ---------------------------- | ------------------ |
| Access JWT    | 15 min    | httpOnly cookie          | secure storage (Keychain/KS) | yes                |
| Refresh JWT   | 30 days   | httpOnly cookie          | secure storage               | yes (sliding)      |
| Device id     | permanent | localStorage (web)       | install id (Flutter)         | no                 |

**Refresh-token rotation + reuse detection** — every refresh issues a new pair and revokes the previous; reuse of an old refresh token logs out **all** sessions for that user (likely token theft).

### 5.2 New tables

```prisma
model Session {
  id           String   @id @default(cuid())
  userId       String
  deviceId     String                      // stable per install
  device       String?                     // "iPhone 15 Pro", "Chrome on macOS"
  platform     SessionPlatform             // WEB / IOS / ANDROID / ADMIN
  ip           String?
  userAgent    String?
  refreshTokenHash String                  // sha256 of current refresh token
  lastUsedAt   DateTime @default(now())
  expiresAt    DateTime
  revokedAt    DateTime?
  createdAt    DateTime @default(now())

  user         User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, revokedAt])
  @@index([deviceId])
}

model DeviceToken {                        // for FCM / APNs push
  id        String   @id @default(cuid())
  userId    String
  platform  DevicePlatform                 // ANDROID / IOS / WEB_PUSH
  token     String   @unique
  appBuild  String?
  locale    String?
  lastSeen  DateTime @default(now())
  createdAt DateTime @default(now())

  user      User @relation(fields: [userId], references: [id], onDelete: Cascade)

  @@index([userId, platform])
}
```

### 5.3 Permission registry (typed)

Replace ad-hoc strings with one source of truth:

```ts
// src/common/auth/permissions.ts
export const PERMISSIONS = {
  Blog:    { read:'blog.read', create:'blog.create', update:'blog.update', delete:'blog.delete', publish:'blog.publish' },
  User:    { read:'user.read', impersonate:'user.impersonate', suspend:'user.suspend' },
  Billing: { read:'billing.read', manage:'billing.manage' },
  Org:     { read:'org.read', manage:'org.manage', delete:'org.delete' },
  // ...
} as const;
export type Permission = typeof PERMISSIONS[keyof typeof PERMISSIONS][keyof any];
```

Seed script consumes `PERMISSIONS` to populate the `Permission` table, eliminating drift.

### 5.4 Built-in roles (platform-wide)

This is a B2C platform — roles describe what kind of *staff* a user is, not membership in a tenant.

| Role           | Audience       | Default permissions                                       |
| -------------- | -------------- | --------------------------------------------------------- |
| `SUPER_ADMIN`  | Founders / lead | everything, including impersonation and destructive ops  |
| `ADMIN`        | Operations     | content + user moderation, no destructive system actions  |
| `MODERATOR`    | Trust & safety | comment / blog moderation, user suspend                   |
| `SUPPORT`      | Customer care  | read user data, reset 2FA, refund, no content writes      |
| `EDITOR`       | Content team   | blog/cms read+write, no user data                         |
| `USER`         | End user       | own resources only (the default, no admin access)         |

`User.role` defaults to `USER`. Admin roles are assigned by a `SUPER_ADMIN` from the admin dashboard. RBAC `Permission` rows attach to roles to allow fine-grained customization without code changes.

### 5.5 Web CSRF

For cookie-auth web routes, add `csurf`-equivalent: double-submit cookie. Mobile/Bearer routes are CSRF-exempt.

---

## 6. Admin dashboard design system

> The reference file `admin-dashboard-design-architechture.txt` is empty, so this is a from-scratch design covering both the **API contract** (what this backend exposes) and the **UI consumption pattern** the frontend should follow.

### 6.1 Module map

```
/api/v1/admin
├── /auth                  login, refresh, 2FA, logout (admin scope)
├── /me                    current admin profile
├── /dashboard             overview KPIs, charts, recent activity, quick actions
├── /users                 list, view, suspend, impersonate, reset password, notes/tags, delete
├── /team                  internal staff view + invites (filtered users by role)
├── /roles                 role + permission management (USER/ADMIN/MOD/SUPPORT/EDITOR)
├── /audit-logs            paginated audit trail with filters
├── /content
│   ├── /blogs             CRUD, schedule, feature, moderate
│   ├── /categories        tree CRUD
│   ├── /tags              CRUD
│   └── /comments          moderate (approve/spam/reject)
├── /media                 library, upload, delete, folder
├── /cms
│   ├── /site-settings     branding, contact, social (singleton)
│   ├── /seo               meta defaults, GA/GTM ids
│   ├── /pages             static pages
│   └── /redirects         301/302 management
├── /notifications
│   ├── /broadcast         send to user / segment (e.g. inactive 30d)
│   └── /templates         email + push templates
├── /payments
│   ├── /plans             plan catalogue (free/pro/...)
│   ├── /subscriptions     view, cancel, refund
│   ├── /transactions      list payments, search by trxId/phone
│   ├── /coupons           promo codes + redemption tracking
│   ├── /usage             per-user plan-limit meters
│   └── /reconciliation    manual settlement vs provider CSV (BD providers)
├── /analytics
│   ├── /traffic           pageview/source/device
│   ├── /content           top blogs, conversion
│   ├── /revenue           MRR, ARPU, churn, payment-method mix (bKash/Nagad/card)
│   ├── /funnels           configurable multi-step funnels
│   ├── /cohorts           weekly retention cohorts
│   ├── /plan-conversion   free → trial → paid → churn
│   ├── /feature-usage     event tracking summaries
│   └── /views             saved + shared analytics views
├── /integrations          third-party providers (email/payment/sms/push/analytics/AI/oauth)
├── /api-keys              programmatic-access keys with scopes + rate limits
├── /webhooks              outbound webhook endpoints + delivery logs + retry
├── /support
│   └── /tickets           customer-support tickets, assignment, SLA, internal notes
├── /custom-fields         define typed extra fields on User/Blog/Ticket/Payment
├── /data
│   ├── /exports           job-backed exports (CSV/XLSX/JSON)
│   ├── /imports           upload → validate → start (CSV mapping)
│   └── /schedules         recurring exports via cron
├── /settings
│   ├── /profile           name, phone, avatar
│   ├── /account           email change, danger zone
│   ├── /security          password, 2FA, recovery codes, sessions
│   ├── /appearance        theme, density, date/time/currency format
│   ├── /preferences       language, timezone, week-start
│   ├── /notifications     per-channel, per-topic, quiet hours
│   └── /privacy           GDPR export / erase
├── /docs                  help-center articles (read + admin authoring)
├── /search                global Cmd+K search across all resources
├── /system
│   ├── /health            liveness/readiness/queues/redis/db/providers
│   ├── /jobs              BullMQ admin (failed retries, DLQ)
│   ├── /feature-flags     toggle experiments + rollout %
│   ├── /cache             flush, inspect
│   ├── /errors            Sentry summary
│   └── /maintenance       drain mode, broadcast banner
└── /reports               scheduled CSV/PDF exports (queue-backed)
```

### 6.2 Dashboard widgets (the `/dashboard` endpoint)

Single endpoint returns a typed widget bundle, frontend renders cards:

```ts
GET /api/v1/admin/dashboard?range=30d
→ {
    kpis: {
      mrr:          { value, deltaPct },
      activeUsers:  { value, deltaPct },     // DAU / MAU
      newSignups:   { value, deltaPct },
      paidUsers:    { value, deltaPct },
      churnRate:    { value, deltaPct },
    },
    charts: {
      revenueOverTime:    TimeSeries,
      signupsOverTime:    TimeSeries,
      topPages:           { url, views }[],
      trafficSources:     { source, sessions }[],
      paymentMethodMix:   { method, amount }[],   // bKash / Nagad / card / etc.
    },
    activity:     AuditLogEntry[],          // last 20
    queueHealth:  { name, waiting, active, failed }[],
    systemAlerts: Alert[],                  // failed jobs, slow queries, error rate
  }
```

### 6.3 Admin UX guarantees the API enforces

- **Server-side filtering, sorting, pagination** for every list endpoint (offset+limit, ≤ 100/page) with consistent shape:
  ```ts
  { items: T[], total: number, page: number, pageSize: number, hasMore: boolean }
  ```
- **Bulk actions** endpoints (`POST /users/bulk-suspend`, `POST /blogs/bulk-publish`) accept `{ ids: string[] }`.
- **Soft delete with restore** on every destructive action.
- **Audit log entry** auto-created via `AuditInterceptor` for every non-GET admin call.
- **Idempotency keys** on POST (`Idempotency-Key` header) to prevent double-submits.
- **Export** (`GET /:resource/export?format=csv|xlsx`) is queue-backed — returns `{ jobId }`, polled via `/reports/:jobId`.
- **Real-time updates** over the existing notification gateway: `admin:dashboard:metrics`, `admin:queue:health` channels.

### 6.4 Admin role enforcement

All `/admin/*` routes require `JwtAuthGuard` + `RolesGuard(@Roles('SUPER_ADMIN','ADMIN','MODERATOR','SUPPORT','EDITOR'))`. Inside controllers, finer-grained `@Permissions(...)` gates destructive actions (e.g. only `SUPER_ADMIN` can call `DELETE /users/:id`). `USER` role is denied at the gate before reaching any handler.

**Optional hardening:** put `/api/v1/admin/*` behind a separate domain (`admin.app.com`) with an IP allowlist or a Cloudflare Access policy. The backend code stays the same; only Nginx/Ingress rules change.

---

## 7. Mobile (Flutter) layer

### 7.1 New endpoints under `/api/v1/mobile`

```
/auth
  POST  /login                          email+password
  POST  /login/social                   google/apple ID token (verified server-side)
  POST  /register
  POST  /refresh                        device-bound refresh
  POST  /logout                         revokes one session
  POST  /logout/all                     revokes all sessions
  POST  /forgot-password
  POST  /verify-otp
  POST  /reset-password

/devices
  POST  /register                       upsert FCM/APNs token + locale + appBuild
  POST  /unregister
  GET   /sessions                       active sessions list (for "Logout other devices" UX)
  DELETE /sessions/:id

/me
  GET   /                                profile
  PATCH /                                update profile
  POST  /avatar                          presigned-URL flow
  PATCH /preferences                     locale, theme, push toggles

/feed                                    paginated cursor-based home feed
/notifications                          list, mark-read, mark-all-read
/blogs                                   read-only public + auth-scoped
/search                                  full-text across blogs/users

/app
  GET   /version                         { latest, minimum, forceUpgrade, releaseNotes }
  GET   /config                          remote feature flags + URLs (T&C, privacy)
```

### 7.2 Mobile-specific concerns the backend handles

- **Force-upgrade**: every mobile request checks `X-App-Version` header against `App.minimum`; if older, returns `426 Upgrade Required` with deep link to store.
- **Localization**: `Accept-Language` header drives email/push template selection.
- **Battery-friendly polling**: cursor-based pagination + `If-Modified-Since` on feed.
- **Offline support**: backend exposes `updatedAt` and `etag` on every entity for client-side cache invalidation.
- **Push**: `PushService` (new) abstracts FCM (`firebase-admin`) and APNs (`@parse/node-apn`); `NotificationProcessor` fan-outs to all `DeviceToken` rows for the user, removes invalidated tokens on `NotRegistered` / `BadDeviceToken`.
- **Deep links**: notification payload includes `data.deeplink: "app://blog/:slug"`.
- **Social login**: never trust the client — verify Google/Apple ID tokens server-side (already done for Google; replicate for Apple).

### 7.3 Push pipeline

```
NotificationService.create()
  → write Notification row
  → publish to NOTIFICATION queue
NotificationProcessor
  → if user has DeviceToken rows → enqueue PUSH jobs
  → emit Redis pubsub for WebSocket fan-out
PushProcessor
  → group by platform, batch FCM (multicast) / APNs
  → on permanent failure → delete DeviceToken
```

---

## 8. Web app layer

`/api/v1/web/*` mirrors `/mobile/*` semantically but with cookie auth + CSRF + browser-friendly redirects for OAuth callbacks. Adds:

- `POST /web/contact` — public contact form (rate-limited per IP, hCaptcha required).
- `GET /web/og/:slug` — server-rendered OG preview redirect (for crawlers).
- `GET /api/v1/public/sitemap.xml`, `/robots.txt`, `/rss.xml` — already exist, move under `/public/*`.

CSRF: `csurf` double-submit pattern. Token issued at `/web/csrf` (idempotent), required as `X-CSRF-Token` header on POST/PUT/DELETE.

---

## 9. Payments & subscriptions (Bangladesh)

Stripe doesn't onboard Bangladeshi merchants reliably. The default stack is **SSLCommerz** (covers cards + bKash + Nagad + Rocket + bank in one integration), with optional **bKash direct** and **Nagad direct** for higher conversion on those rails. The architecture treats the gateway as a pluggable adapter so you can swap or stack providers per app.

### 9.1 The provider abstraction

```ts
// src/infra/payments/payment-provider.interface.ts
export interface PaymentProvider {
  readonly code: 'sslcommerz' | 'bkash' | 'nagad' | 'manual';

  // Hosted-checkout style: server creates a session, returns a redirect URL.
  initCheckout(input: InitCheckoutInput): Promise<{ checkoutUrl: string; providerRef: string }>;

  // Verify after the user lands on success URL OR a webhook fires.
  verifyTransaction(providerRef: string): Promise<PaymentEvent>;

  // Webhook / IPN signature verification.
  verifyCallback(req: Request): Promise<PaymentEvent>;

  refund(input: RefundInput): Promise<{ refundRef: string; status: 'pending' | 'done' }>;
}
```

Implementations live under `src/infra/payments/{provider}/`:
- `sslcommerz/` — REST API, IPN callback, validation API.
- `bkash/` — tokenized checkout (grant token → create → execute → query).
- `nagad/` — RSA-signed sandbox/live URLs.
- `manual/` — admin marks a payment as received (offline bank transfer).

`PaymentService` is provider-agnostic: it picks the provider by `Plan.preferredProvider` or user choice at checkout, persists a `Payment` row in `PENDING`, calls `initCheckout`, redirects, and only flips to `SUCCEEDED` when `verifyTransaction` (or the webhook) confirms.

### 9.2 Schema (B2C, user-owned)

```prisma
model Plan {
  id              String   @id @default(cuid())
  code            String   @unique             // free / pro / pro_yearly / lifetime
  name            String
  description     String?
  amount          Int                           // BDT, smallest unit (paisa = 1/100 BDT)
  currency        String   @default("BDT")
  interval        BillingInterval               // MONTH / YEAR / ONE_TIME
  intervalCount   Int      @default(1)
  features        Json                          // { maxBlogs, removeAds, prioritySupport, ... }
  trialDays       Int      @default(0)
  isPublic        Boolean  @default(true)
  sortOrder       Int      @default(0)
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt
}

model Subscription {
  id                  String      @id @default(cuid())
  userId              String
  planId              String
  status              SubStatus                 // TRIALING / ACTIVE / PAST_DUE / CANCELED / EXPIRED
  currentPeriodStart  DateTime
  currentPeriodEnd    DateTime
  trialEndsAt         DateTime?
  cancelAtPeriodEnd   Boolean     @default(false)
  canceledAt          DateTime?
  lastPaymentId       String?
  createdAt           DateTime    @default(now())
  updatedAt           DateTime    @updatedAt

  user                User        @relation(fields: [userId], references: [id], onDelete: Cascade)
  plan                Plan        @relation(fields: [planId], references: [id])
  payments            Payment[]

  @@index([userId, status])
  @@index([currentPeriodEnd, status])           // for the renewal cron
}

model Payment {
  id              String   @id @default(cuid())
  userId          String
  subscriptionId  String?
  provider        PaymentProviderCode           // SSLCOMMERZ / BKASH / NAGAD / MANUAL
  providerRef     String                        // tran_id / paymentID / orderId
  method          String?                       // "bkash" / "nagad" / "card" / "rocket" / "bank"
  amount          Int                           // BDT smallest unit
  currency        String   @default("BDT")
  status          PaymentStatus                 // PENDING / SUCCEEDED / FAILED / REFUNDED
  customerPhone   String?                       // useful for BD reconciliation
  failureReason   String?
  rawCallback     Json?                         // last verified provider payload (for audit)
  refundedAmount  Int      @default(0)
  paidAt          DateTime?
  createdAt       DateTime @default(now())
  updatedAt       DateTime @updatedAt

  user            User          @relation(fields: [userId], references: [id])
  subscription    Subscription? @relation(fields: [subscriptionId], references: [id])

  @@unique([provider, providerRef])
  @@index([userId, status])
  @@index([status, createdAt])
}

model Refund {
  id          String   @id @default(cuid())
  paymentId   String
  amount      Int
  reason      String?
  refundRef   String?
  status      RefundStatus                      // PENDING / DONE / FAILED
  createdBy   String                            // admin userId
  createdAt   DateTime @default(now())

  payment     Payment  @relation(fields: [paymentId], references: [id])
}

enum BillingInterval     { MONTH YEAR ONE_TIME }
enum SubStatus           { TRIALING ACTIVE PAST_DUE CANCELED EXPIRED }
enum PaymentProviderCode { SSLCOMMERZ BKASH NAGAD MANUAL }
enum PaymentStatus       { PENDING SUCCEEDED FAILED REFUNDED }
enum RefundStatus        { PENDING DONE FAILED }
```

> **No `Invoice` model needed for v1.** A "Succeeded" `Payment` row is the receipt — render it as a PDF on demand. Add `Invoice` later if accountants ask for sequential invoice numbers.

### 9.3 Endpoints

```
# Web + Mobile — initiating a payment
POST   /api/v1/{web,mobile}/payments/checkout
       body: { planId, provider: 'sslcommerz' | 'bkash' | 'nagad' }
       → { checkoutUrl, paymentId }

GET    /api/v1/{web,mobile}/payments/:id              # poll status
POST   /api/v1/{web,mobile}/payments/:id/verify       # explicit verify after redirect

# Subscriptions
GET    /api/v1/{web,mobile}/subscription              # current sub
POST   /api/v1/{web,mobile}/subscription/cancel       # marks cancelAtPeriodEnd
POST   /api/v1/{web,mobile}/subscription/resume

# Webhooks / IPN  (one route per provider, signature verified)
POST   /api/v1/internal/payments/sslcommerz/ipn
POST   /api/v1/internal/payments/bkash/webhook
POST   /api/v1/internal/payments/nagad/callback

# Admin
GET    /api/v1/admin/payments/transactions?status=&provider=&phone=&from=&to=
POST   /api/v1/admin/payments/:id/refund
POST   /api/v1/admin/payments/manual                  # mark offline payment received
GET    /api/v1/admin/subscriptions
GET    /api/v1/admin/plans  POST  PATCH  DELETE
```

### 9.4 The renewal cron (the part Stripe used to do for you)

Bangladeshi gateways don't have native recurring billing, so the backend runs a daily cron:

```
BillingProcessor (cron, every hour)
  ├─ find Subscription where currentPeriodEnd ≤ now AND status = ACTIVE
  ├─ if cancelAtPeriodEnd → set EXPIRED, notify user
  ├─ else attempt charge:
  │     - if user has a saved bKash agreement → tokenized recurring
  │     - else send "renewal due" notification + 3-day grace period
  ├─ on success → extend currentPeriodEnd, write Payment, send receipt
  └─ on failure (after retries) → set PAST_DUE, then EXPIRED on day N+3
```

### 9.5 Plan-feature gating

- `Plan.features` is a JSON blob (`{ maxBlogs: 50, removeAds: true }`).
- `PlanFeatureGuard` reads the user's active subscription, denies the request with `402 PAYMENT_REQUIRED` + the plan needed.
- `EntitlementService` exposes `userHas('removeAds')` for use anywhere in the codebase.

### 9.6 Reconciliation & ops

- **Idempotency**: `(provider, providerRef)` is unique → re-delivered IPNs are no-ops.
- **Out-of-band callback**: if SSLCommerz IPN doesn't arrive in 5 min, the verify-on-redirect path catches it.
- **Daily reconciliation job**: pulls a transaction list from each provider's API, marks any `Payment` we missed as `SUCCEEDED`, and flags discrepancies for admin review.
- **PII**: customer phone is stored (BD support uses it to look up payments). Encrypted at rest with `pgcrypto` (see §12.2).
- **Test mode**: each provider has a sandbox host in `.env`; staging always points to sandbox; production credentials live only in the prod secret store.

### 9.7 Module: `PaymentsModule`

```
src/modules/payments/
├── payments.module.ts
├── payment.service.ts           # provider-agnostic orchestration
├── subscription.service.ts      # lifecycle: trial / activate / cancel / renew
├── entitlement.service.ts       # "does user X have feature Y?"
├── refund.service.ts
├── billing.cron.ts              # @Cron daily — scans for renewals
└── guards/
    └── plan-feature.guard.ts

src/infra/payments/
├── payment-provider.interface.ts
├── payment-provider.registry.ts # picks provider by code
├── sslcommerz/
├── bkash/
├── nagad/
└── manual/
```

---

## 10. Notifications & realtime

### 10.1 Channels

| Channel    | Transport            | Use case                                      |
| ---------- | -------------------- | --------------------------------------------- |
| In-app     | DB row + WebSocket   | Bell icon, mark-as-read                       |
| Email      | BullMQ → SES/SendGrid| Transactional + digests                       |
| Push       | BullMQ → FCM/APNs    | Mobile alerts                                 |
| Web push   | BullMQ → VAPID       | Browser notifications (optional)              |
| SMS        | BullMQ → Twilio      | OTP / critical alerts (later)                 |

One `NotificationService.send(userId, type, payload, channels)` dispatches to all enabled channels respecting `NotificationSettings` per-user toggle and quiet-hours.

### 10.2 Templates

- `EmailTemplate`, `PushTemplate` tables with locale fallback.
- Variables resolved server-side via tiny mustache renderer (no eval).
- Admin UI under `/admin/notifications/templates`.

---

## 11. Files, media & CDN

### 11.1 Two upload modes

| Mode               | When                                | Flow                                                              |
| ------------------ | ----------------------------------- | ----------------------------------------------------------------- |
| **Direct (S3)**    | Mobile, web large files             | `POST /upload/presign` → client `PUT` to S3 → `POST /upload/confirm` |
| **Server proxied** | Admin, < 5MB, needs server-side validation | Multer → server validates → S3 putObject                  |

- All uploads go through **virus scan** (ClamAV in a sidecar) before becoming visible — `Media.scanStatus = PENDING/CLEAN/INFECTED`.
- **Image processing** via `sharp` worker: thumb / medium / large variants written to `/uploads/{key}-{variant}.webp`.
- **CDN**: CloudFront / Cloudflare in front of the bucket; `Media.url` returns CDN host, not raw S3.
- **Signed URLs** for private files (1 h TTL); public files use long-lived `Cache-Control: immutable`.

---

## 12. Observability, security, ops

### 12.1 Observability

| Capability        | Tool                                      | Status                       |
| ----------------- | ----------------------------------------- | ---------------------------- |
| Structured logs   | Pino → stdout → Loki/Datadog/CloudWatch   | ✅ keep, add request id field |
| Errors            | Sentry                                    | ✅ keep, add release tagging  |
| Tracing           | OpenTelemetry → Tempo/Jaeger              | ❌ add                        |
| Metrics           | Prom-client → Prometheus → Grafana        | ❌ add                        |
| Uptime            | External (Better Stack / UptimeRobot)     | ❌ external                   |
| Queue dashboard   | Bull Board mounted at `/admin/jobs`       | ❌ add                        |

### 12.2 Security checklist

- ✅ Helmet, CORS allowlist, compression, cookie-parser
- ✅ Validation pipe (whitelist + forbidNonWhitelisted)
- ✅ Prisma parameterized queries (no raw SQL except RLS bootstrap)
- ✅ bcrypt cost ≥ 12 (verify in `auth.service`)
- ⚠️ Add **CSRF** for cookie surfaces
- ⚠️ Add **hCaptcha/Turnstile** for register/login/contact
- ⚠️ Add **password breach check** (HIBP k-anonymity API)
- ⚠️ Add **per-route throttler tiers** (login: 5/15min/IP; everything else higher)
- ⚠️ Add **JWT key rotation** (`kid` header, two active keys)
- ⚠️ Encrypt PII columns at rest (phone, address) using `pgcrypto`
- ⚠️ Add `Content-Security-Policy` header (currently disabled in dev)
- ⚠️ Run `npm audit` + `pnpm audit` in CI
- ⚠️ Pin Docker base image by digest, not tag

### 12.3 DevOps

- **CI** (GitHub Actions): lint → typecheck → unit + e2e → docker build → push to registry → deploy to staging on `main`.
- **CD**: argo-cd or k8s manifests in `deploy/` directory.
- **Migrations**: `prisma migrate deploy` runs as a k8s `Job` before rollout (init container or pre-deploy hook).
- **Secrets**: K8s Secrets sourced from External Secrets Operator → AWS SSM / Vault. **`.env` only for local dev.**
- **Backups**: Postgres point-in-time recovery (RDS) + nightly logical dumps to S3 with 30-day retention.
- **Drain mode**: `MAINTENANCE_MODE=true` env → readiness probe fails, LB stops sending traffic, in-flight finishes.

---

## 13. Target folder structure

```
src/
├── main.ts
├── app.module.ts
├── bootstrap/                     # main.ts split: helmet, cors, swagger, sentry
│   ├── swagger.ts                 # 4 separate Swagger docs (admin/web/mobile/public)
│   ├── security.ts
│   └── shutdown.ts
│
├── config/
│   ├── env.config.ts              # Zod-validated typed config
│   ├── redis.config.ts
│   └── payments.config.ts         # SSLCommerz / bKash / Nagad credentials
│
├── common/                        # truly cross-cutting only
│   ├── auth/
│   │   ├── permissions.ts         # PERMISSIONS const
│   │   ├── roles.ts
│   │   ├── decorators/            # @Roles, @Permissions, @CurrentUser, @OwnerOf
│   │   └── guards/                # JwtAuthGuard, RolesGuard, PermissionsGuard, OwnerGuard
│   ├── interceptors/              # response, logging, audit, correlation, idempotency
│   ├── filters/
│   ├── pipes/                     # ZodValidationPipe (single source — drop class-validator)
│   ├── dto/                       # PaginationDto, CursorDto, SortDto
│   ├── enums.ts
│   └── utils/
│
├── infra/                         # platform plumbing, no business logic
│   ├── prisma/
│   ├── queues/                    # queue.constants, BullModule registration
│   ├── cache/                     # CacheService + Redis client
│   ├── lock/                      # DistributedLockService
│   ├── pubsub/                    # Redis pubsub
│   ├── storage/                   # S3Service, presign helpers, sharp variants
│   ├── push/                      # FcmService, ApnsService (new)
│   ├── email/                     # transport + templates renderer
│   ├── payments/                  # PaymentProvider interface + sslcommerz/bkash/nagad/manual
│   └── audit/
│
├── modules/                       # domain modules — surface-agnostic services
│   ├── identity/                  # users, sessions, devices, team invites
│   ├── payments/                  # plans, subscriptions, payments, refunds, coupons, usage, entitlements, renewal cron
│   ├── content/                   # blog, category, tag, comment
│   ├── cms/                       # site-settings, seo, sitemap, redirects, static pages
│   ├── media/
│   ├── notification/              # in-app, email, push, web-push fan-out, broadcasts, templates
│   ├── analytics/                 # internal stats + funnels + cohorts + saved views
│   ├── integrations/              # provider catalogue, connect/disconnect/test, IntegrationCallLog
│   ├── api-keys/                  # programmatic access keys + access log
│   ├── webhooks/                  # outbound endpoints, delivery, retry, event catalogue
│   ├── support/                   # tickets, messages, SLA tracking, escalation
│   ├── custom-fields/             # field definitions + values
│   ├── data/                      # imports, exports, scheduled exports
│   ├── docs/                      # help-center articles
│   ├── search/                    # cross-resource search service
│   └── system/                    # health, jobs, feature-flags, maintenance
│
├── api/                           # surface controllers — thin, DTO-mapping only
│   ├── admin/
│   │   ├── admin.module.ts
│   │   ├── auth/
│   │   ├── dashboard/
│   │   ├── users/
│   │   ├── team/                  # internal staff + invites
│   │   ├── roles/
│   │   ├── audit-logs/
│   │   ├── content/
│   │   ├── cms/
│   │   ├── media/
│   │   ├── notifications/
│   │   ├── payments/              # plans, subs, transactions, refunds, coupons, usage, reconciliation
│   │   ├── analytics/
│   │   ├── integrations/
│   │   ├── api-keys/
│   │   ├── webhooks/
│   │   ├── support/
│   │   ├── custom-fields/
│   │   ├── data/                  # imports, exports, schedules
│   │   ├── settings/              # admin's own profile/security/appearance/...
│   │   ├── docs/
│   │   ├── search/
│   │   ├── reports/
│   │   └── system/
│   ├── web/
│   │   ├── web.module.ts
│   │   ├── auth/
│   │   ├── me/
│   │   ├── content/
│   │   ├── payments/              # checkout, subscription, receipts
│   │   └── notifications/
│   ├── mobile/
│   │   ├── mobile.module.ts
│   │   ├── auth/
│   │   ├── devices/
│   │   ├── me/
│   │   ├── feed/
│   │   ├── payments/              # checkout, subscription
│   │   ├── notifications/
│   │   └── app/                   # version, config, force-upgrade
│   ├── public/
│   │   ├── public.module.ts
│   │   ├── blogs/
│   │   ├── sitemap/
│   │   └── health/
│   └── internal/
│       ├── internal.module.ts
│       ├── payments/              # sslcommerz/ipn, bkash/webhook, nagad/callback
│       └── cron/
│
├── workers/                       # bin entrypoints for queue workers
│   ├── email.worker.ts
│   ├── notification.worker.ts
│   ├── push.worker.ts
│   ├── analytics.worker.ts
│   └── payments.worker.ts
│
└── test/
    ├── factories/                 # prisma test factories
    ├── fixtures/
    └── e2e/

prisma/
├── schema.prisma
├── migrations/
└── seed.ts                        # idempotent — uses PERMISSIONS const

deploy/
├── docker/
│   ├── Dockerfile                 # multistage api+worker shared image
│   └── docker-compose.yml
├── k8s/
│   ├── api.deployment.yaml
│   ├── worker.deployment.yaml
│   ├── migrate.job.yaml
│   ├── service.yaml
│   ├── ingress.yaml
│   └── hpa.yaml
└── github-actions/
    ├── ci.yml
    └── release.yml

docs/
├── ARCHITECTURE.md                # → this file
├── DEPLOYMENT.md
├── ENVIRONMENT.md
├── API_VERSIONING.md
├── ADMIN_GUIDE.md
└── CONTRIBUTING.md
```

---

## 14. Refactor roadmap (phased)

> Each phase ships independently and leaves the app in a working state.

### Phase 0 — Hygiene (1 day)

- Add `generated/` to `.gitignore`, regenerate Prisma on `postinstall`.
- Remove unused deps (`sanitize-html`, `uuid` if confirmed unused).
- Pick one validator: keep Zod, drop class-validator (or vice versa).
- Wire `CorrelationIdInterceptor` globally; add `request_id` to Pino logs.
- Write `README.DEV.md` + `ENVIRONMENT.md`.

### Phase 1 — API surface separation (2–3 days)

- Introduce `RouterModule` with admin/web/mobile/public/internal prefixes.
- Move existing controllers under `src/api/{surface}/`; services stay in `src/modules/`.
- Generate **four Swagger docs** at `/api/docs/{admin,web,mobile,public}`.
- Per-surface throttler config.

### Phase 2 — Schema cleanup & ownership rules (1–2 days)

- Drop `User.stripeCustomerId` and `User.stripeOnboardingComplete` (dead Stripe fields).
- Audit every model for explicit owner FK and `onDelete` policy (Cascade vs SetNull).
- Add the `OwnerGuard` + `@OwnerOf` decorator; convert hand-written ownership checks in services to the decorator.
- Cache `SiteSettings` and `SEOSettings` aggressively (read-through, 5-min TTL, invalidate on update).

### Phase 3 — Auth hardening (2–3 days)

- `Session` + `DeviceToken` tables.
- Refresh-token rotation with reuse detection.
- Typed `PERMISSIONS` const + seeded from it.
- CSRF for web; per-route throttler tiers (tight on `/auth/*`).
- hCaptcha on register/login/contact.

### Phase 4 — Mobile push & device API (2–3 days)

- `PushModule` with FCM + APNs services.
- `/mobile/devices` endpoints.
- `PushProcessor` with token cleanup on permanent failure.
- `/mobile/app/version` force-upgrade endpoint.

### Phase 5 — Payments (Bangladesh) (5–7 days)

- `Plan`, `Subscription`, `Payment`, `Refund` models.
- `PaymentProvider` interface + **SSLCommerz** implementation first (covers cards + bKash + Nagad in one).
- Add `bKash` direct adapter for higher conversion (optional but recommended).
- Add `Nagad` direct adapter (optional).
- Webhook/IPN controllers under `/internal/payments/*`, signature-verified.
- `PlanFeatureGuard` + `EntitlementService` for feature gating.
- `BillingProcessor` cron for renewals (no native recurring on BD gateways).
- Daily reconciliation job vs each provider's transaction list.
- Receipt PDF generator (one Payment row → one PDF on demand).

### Phase 6 — Admin dashboard core (3–5 days)

- Per-resource controllers under `/admin/*` (auth/me/dashboard/users/roles/audit-logs/content/cms/media/notifications/payments/analytics/system/reports).
- Dashboard widget endpoint with the full KPI bundle + quick-actions.
- `AuditInterceptor` writes to `AuditLog` for every non-GET.
- Bulk endpoints, idempotency keys, export-as-job pattern.
- Bull Board mounted at `/admin/jobs/board`.

### Phase 6b — Admin dashboard SaaS modules (5–8 days)

Implements the design doc §13–§27 modules that aren't core CRUD:

- **Integrations** — provider catalogue, connect/disconnect/test, masked credentials, call log, webhook event log.
- **API keys** — create-once-show-once, scopes, rate limit per key, usage stats, regenerate flow.
- **Webhooks** — endpoint CRUD, event catalogue, HMAC signing, exponential-backoff delivery, retry, dead-letter, test events.
- **Support / tickets** — Ticket + TicketMessage models, assignment, SLA tracker, escalate, merge, internal notes, stats endpoint.
- **Custom fields** — definitions + values, type-locked after first value, search-by-custom-field.
- **Data** — import upload + validate + start, scheduled exports.
- **Coupons** — schema + validate-at-checkout + admin CRUD.
- **Usage meters** — per-user metric aggregation, plan-limit guard wiring.
- **Help center** — HelpArticle CRUD, search, helpful feedback.
- **Global search** — `/search` aggregator across users/tickets/payments/blogs/audit-logs with Redis-backed recents.
- **Admin settings** — structured `/settings/*` tabs incl. TOTP 2FA + recovery codes.
- **Team invites** — TeamInvite table, invite/accept/resend/revoke.
- **Saved analytics views** — view CRUD + shareable signed URLs.

### Phase 7 — Observability + DevOps (2–4 days)

- OpenTelemetry tracing + Prom-client metrics.
- GitHub Actions CI (lint, typecheck, test, docker build).
- K8s manifests + migrate Job.
- External Secrets Operator wiring docs.

### Phase 8 — Tests (ongoing)

- Replace stubs with real specs.
- Critical paths: auth, billing webhook, multi-tenancy isolation, RBAC denial.
- Goal: 70 % coverage on services, 100 % on guards.

---

## 15. Feature checklist

Legend: ✅ have · ⚠️ partial · ❌ missing · 🆕 new in target

### 15.1 Foundation

- ✅ NestJS 11, TypeScript strict
- ✅ Prisma 7 + PostgreSQL
- ✅ Redis + BullMQ
- ✅ Pino structured logging
- ✅ Sentry error tracking
- ✅ Helmet, CORS, compression, cookie-parser
- ✅ Zod env validation
- ✅ URI versioning (used everywhere — refactor)
- ✅ Swagger / OpenAPI
- ⚠️ Correlation id (interceptor exists, not wired)
- ❌ OpenTelemetry tracing
- ❌ Prom-client metrics
- ❌ GitHub Actions CI/CD
- ❌ K8s manifests

### 15.2 Auth & users

- ✅ Email + password
- ✅ Google / Facebook / Apple OAuth
- ✅ JWT access + refresh
- ✅ 2FA via OTP (email)
- ✅ Email verification, password reset
- ✅ `LoginHistory` audit
- ✅ RBAC (Role + Permission tables)
- ⚠️ Refresh-token rotation (no reuse detection)
- ⚠️ Permissions are raw strings (no typed registry)
- ❌ Device-bound sessions
- ❌ "Logout other devices" UX
- ❌ TOTP / authenticator-app 2FA (only email OTP)
- ❌ Magic-link login
- ❌ SSO (SAML / OIDC)
- ❌ HIBP password-breach check
- ❌ JWT key rotation (kid)
- ❌ CSRF for cookie auth
- ❌ Captcha on auth endpoints

### 15.3 Ownership model (B2C)

- ✅ `User` is the unit of ownership (no orgs)
- ⚠️ `OwnerGuard` + `@OwnerOf` decorator (designed, not implemented)
- ⚠️ Explicit `onDelete` policy per FK (audit needed)
- ⚠️ Singleton `SiteSettings` / `SEOSettings` (works, needs aggressive caching)

### 15.4 Payments (Bangladesh)

- ⚠️ Dead Stripe fields on `User` (drop)
- ❌ `PaymentProvider` interface
- ❌ **SSLCommerz** adapter (default — covers cards/bKash/Nagad/Rocket/bank)
- ❌ **bKash** direct adapter
- ❌ **Nagad** direct adapter
- ❌ Manual / offline payment provider (admin marks received)
- ❌ `Plan`, `Subscription`, `Payment`, `Refund` models
- ❌ Provider IPN/webhook controllers (signature-verified)
- ❌ Renewal cron (`BillingProcessor`)
- ❌ Daily reconciliation job
- ❌ `PlanFeatureGuard` + `EntitlementService`
- ❌ Receipt PDF generation
- ❌ Admin transaction search by phone / trxId / status / provider

### 15.5 Mobile (Flutter)

- ❌ `DeviceToken` table
- ❌ FCM service
- ❌ APNs service
- ❌ `/mobile/*` namespace
- ❌ Force-upgrade endpoint
- ❌ Cursor pagination
- ❌ ETag / If-Modified-Since support

### 15.6 Admin dashboard

- ⚠️ `/api/admin/*` exists but inconsistent with `/admin/cms`
- ⚠️ Admin module is one big folder (split per resource)
- ❌ Unified dashboard widget endpoint with KPI bundle (MRR/ARR/conversion/churn/tickets/API/storage)
- ❌ Plan-distribution donut + payment-method-mix charts
- ❌ Bulk actions, idempotency keys
- ❌ Export-as-job (CSV/XLSX queue-backed)
- ❌ Bull Board UI
- ❌ Feature-flag admin (with rollout % + audience targeting)
- ❌ Maintenance / drain mode
- ❌ Real-time admin metrics over WebSocket
- ❌ User notes/tags + admin-only annotations

### 15.6.1 Admin SaaS modules (per design doc §13–§27)

- ❌ **Integrations** module (provider catalogue, connect/disconnect/test, call log)
- ❌ **API keys** with scopes, rate limits, usage stats
- ❌ **Webhooks** outbound — endpoints, event catalogue, delivery log, retry policy, HMAC signing
- ❌ **Support / tickets** — categories, priority, SLA, internal notes, merge, escalate
- ❌ **Custom fields** — typed extra fields on User/Blog/Ticket/Payment
- ❌ **Data import/export** — upload + column mapping + validation, scheduled exports
- ❌ **Coupons / promo codes** — percent/fixed, redemption tracking, expiry
- ❌ **Usage meters** per user (blogs, storage, api calls vs plan limits)
- ❌ **Funnels + cohorts + plan conversion + feature usage** analytics
- ❌ **Saved + shared analytics views**
- ❌ **Help center / docs** — admin-authored articles with helpful-yes/no feedback
- ❌ **Global search** — Cmd+K, ranked across users/tickets/payments/blogs/audit-logs
- ❌ **Team invites** — pending/accepted/expired flow
- ❌ **Admin settings tabs** — profile / account / security (TOTP + recovery codes) / appearance / preferences / notifications / privacy
- ❌ **TOTP 2FA** (currently only email-OTP 2FA)
- ❌ **Recovery codes** generation + management

### 15.7 Content (blog, CMS, category)

- ✅ Blog CRUD, drafts, schedule, soft delete
- ✅ Comments (nested), tags, categories (tree), views
- ✅ SEO meta (OG, Twitter, schema.org)
- ✅ Sitemap, robots, RSS, html sitemap
- ⚠️ `SiteSettings` / `SEOSettings` are singleton — fine for B2C, just cache aggressively
- ❌ Static pages module
- ❌ 301/302 redirect manager
- ❌ Content versioning / revisions
- ❌ Scheduled publish worker (cron) — verify if `scheduledFor` actually fires

### 15.8 Notifications

- ✅ In-app DB + WebSocket fan-out
- ✅ Email queue
- ⚠️ User notification settings (only `newBooking` toggle — generalize)
- ❌ Push (FCM / APNs)
- ❌ Web push (VAPID)
- ❌ SMS (Twilio)
- ❌ Notification templates with locale
- ❌ Admin broadcast / segmentation
- ❌ Quiet hours / digest

### 15.9 Files & media

- ✅ S3 + local hybrid, presigned URLs
- ✅ `Media` model
- ❌ Direct-to-S3 presigned-PUT for clients
- ❌ Image variants (sharp worker)
- ❌ Virus scan (ClamAV)
- ❌ CDN configuration
- ❌ Folder / tag organisation in admin UI

### 15.10 Analytics

- ✅ GA4 Measurement Protocol
- ✅ Facebook Conversions API
- ✅ `@TrackEvent` decorator
- ❌ Internal analytics dashboard backed by `BlogView` + new event log
- ❌ Funnel / cohort queries

### 15.11 Reliability & ops

- ✅ Health endpoints (liveness/readiness)
- ✅ Multistage Dockerfile
- ✅ docker-compose for dev
- ❌ k8s manifests
- ❌ Pre-deploy migrate Job
- ❌ Secrets management (External Secrets / Vault)
- ❌ DB backup strategy doc
- ❌ Load test scripts (k6 / artillery)
- ❌ Chaos / failure-injection tests

### 15.12 Testing

- ⚠️ Jest configured
- ❌ Real unit tests (all stubs)
- ❌ Integration tests (Prisma + Postgres)
- ❌ E2E auth + tenancy isolation
- ❌ Contract tests for the four surfaces

### 15.13 Documentation

- ✅ `README.md`
- ❌ `README.DEV.md` (referenced, missing)
- ❌ `ANALYTICS_SETUP.md` (referenced, missing)
- ❌ `ARCHITECTURE.md` ← (this document)
- ❌ `DEPLOYMENT.md`
- ❌ `API_VERSIONING.md`
- ❌ `ADMIN_GUIDE.md`
- ❌ `CONTRIBUTING.md`
- ❌ `CHANGELOG.md`

---

## Appendix A — Standard response envelope

All non-streaming JSON responses:

```ts
{
  data:    T | null,
  meta?:   { page?, pageSize?, total?, hasMore?, cursor? },
  error?:  { code: string, message: string, details?: unknown },
  requestId: string,
}
```

Errors use **stable string codes** (`auth/invalid_credentials`, `billing/plan_limit_exceeded`, `tenancy/forbidden`) so mobile clients can localize without parsing English messages.

## Appendix B — Permission naming convention

`{resource}.{action}` lowercase, dot-separated. Resources are singular nouns. Actions: `read`, `create`, `update`, `delete`, plus domain-specific (`publish`, `impersonate`, `restore`, `export`).

## Appendix C — Migration safety rules

1. Every Prisma migration **must be reversible** OR include a written rollback plan in the migration folder.
2. Adding a non-null column → two-step: add nullable + backfill + add `NOT NULL`.
3. Renaming a column → expand-and-contract (add new, dual-write, backfill, switch reads, drop old).
4. Index changes → `CREATE INDEX CONCURRENTLY` on Postgres.
5. Migrations must be idempotent on re-run (CI runs `prisma migrate deploy` twice).
