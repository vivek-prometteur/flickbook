# FlickBook — Progress

Sprint plan: `Movie_Ticket_Booking_Sprint_Plan.md`. Update this file at the end of every task.

## Run locally

```bash
docker compose up -d --wait          # Postgres (5433), test Postgres (5434), Redis cache (6380), Redis queue (6381), Mailpit (8025)
cp backend/.env.example backend/.env
npm install
npm run migrate
npm run dev                          # API :4000, worker, web :5173
npm test                             # backend unit + integration, frontend
```

## Sprint 0 — Sign-off ✅ (2026-12-14)

- [x] D1–D18 approved
- [x] Git repository, `main` pushed

## Sprint 1 — Foundation (branch `feat/s1-foundation`)

- [x] S1-01 `backend/` + `frontend/` scaffolds, npm workspaces, ESM, ESLint, Prettier
- [x] S1-02 Docker Compose: `postgres`, `postgres-test`, `redis` (allkeys-lru), `redis-queue` (noeviction + AOF), `mailpit`
- [x] S1-03 `config/env.js` Zod validation, fail-fast; `.env.example` committed
- [x] S1-04 Umzug migrations (`migrate`, `migrate:undo`, `migrate:status`); first migration enables `btree_gist`; `sync()` banned by lint rule
- [x] S1-05 Express skeleton: `requestContext`, `pino-http` + redaction, `helmet`, `cors`, `validate()`, `errorHandler` with stable codes
- [x] S1-06 `/health/live`, `/health/ready` (DB + both Redis, 2 s timeout each, 503 on failure)
- [x] S1-07 `apiServer.js` / `workerServer.js` with graceful SIGTERM shutdown
- [x] S1-08 Vitest + Supertest + real-Postgres integration harness
- [x] S1-09 Frontend shell: router, QueryClient, Axios instance, Tailwind v4, shadcn (`tsx: false`), layout, 404, error page
- [x] S1-10 GitHub Actions CI: format, lint, migrations on a clean Postgres, frontend build (test steps paused 2026-12-14; re-add before Sprint 5)

Scenarios covered: 12.7.13 (log redaction test), 12.7.14 (error handler hides internals).

### Notes

- Host ports avoid 5432/6379 (a local Postgres already uses 5432).
- `uuid` pinned to `^11.1.1` via npm `overrides` (Sequelize 6 ships 8.x with a moderate advisory; Sequelize only calls v1/v4, which are unaffected, but the override removes the warning).
- SIGTERM shutdown tests skip on Windows (no SIGTERM delivery to child processes); verified in a `node:24-alpine` container (not in CI while test steps are paused).
- The shadcn CLI wrote `import { cn } from "cn"` and installed a third-party `cn` package; replaced with the local `@/lib/utils` helper and added `class-variance-authority`. Check the import after each future `shadcn add`.

## Sprint 2 — Auth and RBAC (branch `feat/s2-auth`, based on `feat/s1-foundation`)

- [x] S2-01 `users`, `refresh_tokens` migration: lowercase-enforced unique email; roles `CUSTOMER`, `ADMIN`, `THEATRE_STAFF` (D12; theatre scope added in S11); refresh tokens stored as SHA-256 hash with `family_id` for rotation/reuse revoke (D13)
- [x] S2-02 `POST /auth/register`, `POST /auth/login`: Argon2id (OWASP baseline 19 MiB / t=2 / p=1); one `INVALID_CREDENTIALS` error for unknown email and wrong password, with a dummy-hash verify so timing matches; 15-min HS256 access token (`JWT_ACCESS_SECRET`, `ACCESS_TOKEN_TTL_SECONDS`); register does not log in. Refresh token/cookie come in S2-03/S2-05
- [x] S2-03 Login starts a refresh family; `POST /auth/refresh` rotates under a row lock (`FOR UPDATE`), 7-day sliding expiry (`REFRESH_TOKEN_TTL_SECONDS`); reuse of a revoked token revokes the family (committed) and logs a warning; `fb_refresh` cookie `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`, cleared on 401. Two concurrent refreshes with one token log the user out (strict D13); S2-09 single-flight interceptor prevents this within a tab
- [x] S2-04 `POST /auth/logout` revokes every active token in the cookie's family (reason `LOGOUT`, under a row lock so a concurrent refresh cannot leave a live token) and clears the cookie; always 204. `GET /auth/me` returns the user fresh from the DB. Minimal `authenticate` middleware (Bearer, HS256 pinned, issuer/audience checked) with one `UNAUTHENTICATED` 401; `authorize(role)` follows in S2-06. Issued access tokens stay valid until expiry (≤15 min)
- [x] S2-05 Origin check (allowlist = `CORS_ORIGINS`; missing Origin refused) on register, login, refresh, logout; signed double-submit CSRF on refresh/logout: readable `fb_csrf` cookie = `HMAC-SHA256(CSRF_SECRET, refresh token)`, echoed in `X-CSRF-Token`, compared in constant time; rotates with every refresh, nothing stored. Failure: 403 `CSRF_FAILED`, cookies untouched. New env `CSRF_SECRET` (required), `COOKIE_DOMAIN` (optional, production `fb_csrf` domain). `refreshCookie.js` replaced by `sessionCookies.js`
- [x] S2-06 `authenticate` (Bearer, HS256 pinned, issuer/audience; 401 `UNAUTHENTICATED`) and `authorize(...roles)` (403 `FORBIDDEN`; role from the token, so a change applies within 15 min). `Roles` re-exported from `users.service.js`. **Unit tests for every role/path combo deferred by owner (2026-12-15), to be written together later**
- [x] S2-07 Redis-backed auth rate limits (`express-rate-limit` + `rate-limit-redis`, cache instance, prefix `rl:auth:*`), per 15-min window: login 20/IP + 10 **failed** per email; register 10/IP + 5 per email; refresh 60/IP (no per-account key: 256-bit tokens, no email). Email keys are SHA-256 hashed (no PII in Redis). 429 `RATE_LIMITED` with `Retry-After` and draft-7 `RateLimit` headers. Redis down = fail open + error log (Argon2id still slows guessing). Limits in env (`AUTH_*_LIMIT`, `AUTH_RATE_LIMIT_WINDOW_SECONDS`); vitest sets them to 10000
- [x] S2-08 `audit_logs` migration: append-only (trigger rejects UPDATE/DELETE/TRUNCATE), actor `USER`/`SYSTEM` with CHECK pairing, `action` format CHECK, before/after/metadata `jsonb`, `reason`, `request_id`; indexes for entity, actor and time. No PII in audit rows (so D14 anonymization never needs to edit them). `audit.record({actor, action, entity, before, after, reason, requestId}, {transaction})` in `modules/audit/`. `PATCH /admin/users/:userId/role` (ADMIN, reason required, row lock, audited in the same transaction; no self-change; same role = no-op, no row). Refresh-token reuse now writes `auth.refresh_token_reuse_detected` (SYSTEM) only when a live token was actually revoked, so an old cookie after logout is a plain 401 with no alarm
- [x] S2-09 Frontend auth: `features/auth/` with RHF + Zod login/register forms (schemas mirror the backend; server `VALIDATION_ERROR` details land on their fields, other codes become one form message), `AuthProvider`/`useAuth` (Context: `loading` / `authenticated` / `anonymous`), register then auto-login. `lib/axios.js`: access token in module memory only, Bearer on every request; a 401 `UNAUTHENTICATED` triggers one single-flight refresh and one retry (never on auth endpoints); refresh/logout send `X-CSRF-Token` from `fb_csrf`; refreshes are also serialized across tabs with the Web Locks API (strict D13 reuse detection would otherwise log out two tabs refreshing at once). Page load restores the session with one refresh, skipped when no `fb_csrf` cookie exists. Routes: `GuestOnly` (`/login`, `/register`, returns to a same-app `?redirect=` only), `RequireAuth` (`/account`), `RequireAuth roles=[ADMIN]` (`/admin`, 403 page otherwise); UI guards only, the API still enforces roles. New deps: `react-hook-form`, `zod`, `@hookform/resolvers` (forms, per stack). shadcn `input`/`label` written by hand (CLI again tried to install `cn`; `npm i -w` hits an npm 11.19 arborist bug, so deps were added to `package.json` then `npm install`). Bundle now 556 KB (was 369 KB) → Vite >500 KB warning; route code-splitting left for S12. Auth component/hook tests deferred with the other tests

## Sprint 3 — Catalogue (branch `feat/s3-catalogue`)

- [x] S3-01 `movies` migration: title, description, language (ISO 639-1 code from a fixed list, CHECK), duration (1–600 min), `release_date` (`date`), CBFC certification (CHECK), https `poster_url` (R13), `archived_at`. D17 unique index on `(lower(title), language, release_date)`, archived movies included (unarchive instead of re-creating). Status is derived, never stored: ARCHIVED if `archived_at` is set, else UPCOMING before `release_date` begins in `CATALOGUE_TIMEZONE` (new env, default `Asia/Kolkata`, validated with Luxon), else ACTIVE. Admin API `/admin/movies`: create (409 `MOVIE_ALREADY_EXISTS`), get (archived included), PATCH (partial; null clears description/poster; 409 `MOVIE_ARCHIVED` on archived movies), archive/unarchive (reason required, row lock, `movie.archived`/`movie.unarchived` audit rows in the same transaction; repeat = no-op, no audit row). Public `GET /movies/:id` (archived = 404). No delete endpoint; S4 adds `shows.movie_id … ON DELETE RESTRICT`. New dep: `luxon` (approved stack; catalogue date math). Verified manually against the running API (25 calls); automated tests deferred
- [x] S3-02 `cities` (unique `(lower(name), lower(state))`, so one name may exist in two states) and `theatres` (`city_id` FK `ON DELETE RESTRICT`; unique `(city_id, lower(name))`, owner-approved 2026-12-16; IANA `timezone`). Timezone is validated in the API (`shared/utils/timezone.js`): Luxon must accept it **and** it must be a canonically spelled `Area/Location` name, because Luxon alone accepts `asia/kolkata` and bare `UTC`, and Node's ICU cannot canonicalize (`Asia/Kolkata` resolves to `Asia/Calcutta`). Admin API: cities create/PATCH/DELETE, theatres create/get/PATCH/DELETE; public `GET /cities` (whole list, alphabetical, unpaginated). Unknown `cityId` → 404 `CITY_NOT_FOUND` via the FK (no cross-module lookup). Deletes are refused by the database while dependents exist (409 `CITY_HAS_THEATRES`, `THEATRE_HAS_DEPENDENTS` once S3-03 screens reference theatres); successful deletes write `city.deleted` / `theatre.deleted` audit rows with the removed values. Theatre timezone can still change freely: S4 must decide the rule once shows exist. Verified manually (25 calls plus cleanup deletes and audit check)
- [x] S3-03 `screens` (theatre FK `RESTRICT`, name unique per theatre, `layout_version` = current layout) and `seats` (one row per physical seat per layout version: `row_label` + `seat_number` shown to customers, `grid_row`/`grid_col` for drawing, `category` `STANDARD`/`PREMIUM`/`RECLINER` (owner-approved 2026-12-16; S4 pricing keys, R10), `is_disabled`). Unique `(screen_id, layout_version, row_label, seat_number)` and `(…, grid_row, grid_col)`: `layout_version` is in the key (owner-approved; Sprint Plan S3-03 row updated) so S3-04 can add a version while old seats stay for past shows. Seats → screens `ON DELETE CASCADE` (seats are part of the screen; S4's RESTRICT FKs from shows/show_seats will block deleting a scheduled screen). Aisles are skipped grid columns, not rows; capacity (sellable seats) is computed, not stored. `POST /admin/theatres/:id/screens` takes a compact row list (`label`, `category`, `seats`, `aisleAfter`, `disabled`), expanded server-side by `expandLayout` (reused by S3-04) and written with the screen in one transaction (one bulk INSERT). Input limits: 26 rows, 60 seats/row, 1000 seats, ≥1 sellable. Also `GET /admin/theatres/:id/screens` (with capacity, one query), `GET/PATCH(rename)/DELETE /admin/screens/:id`; delete audited (`screen.deleted`). Unknown theatre → 404 `THEATRE_NOT_FOUND`; deleting a theatre with screens now returns 409 `THEATRE_HAS_DEPENDENTS`. Verified manually (layout drawn and checked, 1000-seat screen, all validation paths, cascade delete, audit rows)
