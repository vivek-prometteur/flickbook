# FlickBook — Sprint Plan

**Companion to:** `Movie_Ticket_Booking_Project_Specification.md` (canonical spec; it wins on any conflict)
**Status:** Draft for project-owner approval · **Updated:** 2026-12-14

This file is the working guide for coding: what was fixed in the spec, which business values need sign-off, and what to build in each sprint. The stack and engineering rules are in `CLAUDE.md` and are not repeated here.

**No extra documents.** Design lives in code, migrations, tests and `docs/design/openapi.yaml`. The only docs are this file, `PROGRESS.md`, and an ADR **only** when we deviate from the spec. No SRS, HLD, diagrams or runbook files.

---

## 1. Spec Fixes (decided — build this way)

IDs are referenced from `CLAUDE.md` and code comments. Keep them.

| # | Fix |
|---|---|
| R1 | `payments.reservation_id` NOT NULL; `payments.booking_id` nullable until confirmation; `bookings.reservation_id` UNIQUE; index `payments(reservation_id, status)`. |
| R2 | Seat claims: `show_seats.status` + `reservation_id` is authoritative, locked `FOR UPDATE` in `seat_id` order; backstop partial unique index `booking_seats(show_seat_id) WHERE status = 'CONFIRMED'` (`CLAUDE.md` §4.2). |
| R3 | `idempotency_keys` table, UNIQUE `(scope, user_id, key)`; different `request_hash` → 422 `IDEMPOTENCY_KEY_REUSED`. |
| R4 | `tickets (booking_id, token_hash, status, scanned_at, scanned_by)`; scan = `UPDATE … SET status='USED' WHERE id=$1 AND status='VALID'` and check row count. |
| R5 | `outbox_events` arrives with booking confirmation (Sprint 8), not later. |
| R6 | BullMQ + worker process bootstrapped in Sprint 6 for reservation expiry. |
| R7 | User cancels a reservation while payment is in flight → release seats; a later capture is auto-refunded. |
| R8 | Webhook dedupe on `x-razorpay-event-id` (verify in current Razorpay docs in Sprint 7), UNIQUE `(gateway, event_id)`; raw-body hash only if the header is missing. |
| R9 | `cities` table; theatres belong to a city. |
| R10 | `seats.category` + `show_pricing (show_id, category, price_paise)`; price copied into `show_seats.price_paise` as the snapshot. |
| R12 | Booking stores `subtotal_paise`, `fee_paise`, `tax_paise`, `total_paise`. |
| R13 | Email via Nodemailer (Mailpit locally). Posters are a URL for v1. |
| R14 | Scheduled jobs use BullMQ Job Schedulers, never `node-cron`. |
| R15 | Account deletion anonymizes PII, keeps bookings/payments (D14). |
| R16 | Bookability is derived; show status is only `SCHEDULED`, `CANCELLED`, `COMPLETED`. |
| R17 | Per-user hold limits (D3, D4) plus rate limiting. |
| R18 | Same registrable domain: `app.<domain>` / `api.<domain>`; refresh cookie `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth`; Origin check + double-submit CSRF on refresh/logout. |
| R19 | Two Redis instances: cache, and queue with `noeviction`. |
| R20 | ESM everywhere; migrations via Umzug (`migrate.js`). |
| R21 | Overlap guard on stored `blocked_until` (end + D15 buffer, computed with Luxon), GiST exclusion + CHECK, as written in `CLAUDE.md` §4.6. |
| R22 | Real Postgres in tests (`postgres-test` in Docker Compose); concurrency tests run serially. |
| R24 | API host must support WebSockets (Render/Railway/Fly/VPS); Redis adapter when >1 instance. |

Missing endpoint in spec §13: refund status is `GET /api/v1/bookings/:bookingId/refunds`.

There are no separate design files. Build from spec §7 (data), §8–§9 (reservation and payment flows), §11 (state machines) and the invariants in `CLAUDE.md` §4.

---

## 2. Business Decisions — Approved

All recommended defaults were **approved by the project owner on 2026-12-14** (spec §20, `CLAUDE.md` §5). Keep every value in config so a later change needs no migration. Changing a value later needs owner approval and an update to this table.

| ID | Decision | Approved value | Status | Needed by |
|---|---|---|---|---|
| D1 | Hold duration | 8 min, no extension | APPROVED | S5 |
| D2 | Booking cutoff | 15 min before start | APPROVED | S4 |
| D3 | Max seats per reservation | 10 | APPROVED | S5 |
| D4 | Max active reservations per user | 1 per show, 2 overall | APPROVED | S5 |
| D5 | Late payment after expiry | Always auto-refund; no seat recovery | APPROVED | S8 |
| D6 | Min hold time left to start payment | 60 s | APPROVED | S7 |
| D7 | Customer cancellation window | Until 4 h before show; whole booking only | APPROVED | S9 |
| D8 | Refund on customer cancel | Subtotal refunded; fee kept | APPROVED | S9 |
| D9 | Fees and taxes | Flat per-ticket convenience fee (config), ₹30 per ticket (amount owner-approved 2026-12-23); GST deferred | APPROVED | S7 |
| D10 | Refund on admin show cancel | 100% incl. fee, automatic | APPROVED | S9 |
| D11 | Partial refunds | Not in v1 | APPROVED | S9 |
| D12 | Who scans tickets | `THEATRE_STAFF` role scoped to a theatre | APPROVED | S11 |
| D13 | Sessions | Access 15 min; refresh 7 days, rotating, family revoke on reuse | APPROVED | S2 |
| D14 | Account deletion | Anonymize PII, keep bookings/payments | APPROVED | S11 |
| D15 | Gap between shows | 20 min cleaning buffer | APPROVED | S4 |
| D16 | Currency/locale | INR in paise; `en-IN` | APPROVED | S3 |
| D17 | Movie uniqueness | `(lower(title), language, release_date)` | APPROVED | S3 |
| D18 | Booking reference | `FB-` + 8 random Crockford base32 chars, UNIQUE | APPROVED | S8 |

---

## 3. How to Build Each Slice

One vertical slice per branch (`feat/<sprint-id>-<slug>`), in this order:

1. Migration (up + down) with all constraints and indexes.
2. Model + repository.
3. Service (business rules, transaction, state-machine check, outbox row).
4. Zod schema, controller, route.
5. Tests: unit for rules/state machines; integration against real Postgres; concurrency suite if reservations/payments/bookings/refunds changed.
6. Add the endpoint to `docs/design/openapi.yaml`.
7. Frontend feature (API function → hook → page), MSW component test.
8. Tick the item in `PROGRESS.md`.

---

## 4. Sprints

2-week sprints, 1–2 developers, Sprints 0–13 (about 28 weeks including the Sprint 13 buffer). Each sprint ends with green CI and `PROGRESS.md` updated. Scenario numbers refer to spec §12.

### Sprint 0 — Sign-off (done 2026-12-14)

- [x] Owner approved D1–D18 (§2).
- [x] Git repository initialized.
- [ ] Create `PROGRESS.md` with the sprint items below as checkboxes (first task of Sprint 1).

Tables and state machines are written directly as migrations and code in the sprint that needs them, following spec §7, §11 and `CLAUDE.md` §4. The OpenAPI contract is written per slice (step 6 above).

### Sprint 1 — Foundation

| ID | Item | Done when |
|---|---|---|
| S1-01 | `backend/` + `frontend/` scaffolds | `npm run dev` starts both; ESM, ESLint, Prettier. |
| S1-02 | Docker Compose | `postgres`, `postgres-test`, `redis`, `redis-queue` (`noeviction`), `mailpit` with one command. |
| S1-03 | `config/env.js` | Zod-validated env, fails fast; `.env.example` committed. |
| S1-04 | Umzug migrations | `npm run migrate` / `migrate:undo` work; no `sync()`. |
| S1-05 | Express skeleton | `requestContext`, `pino-http` with redaction, `helmet`, `cors`, `validate()`, `errorHandler` with stable error codes. |
| S1-06 | Health | `/health/live`; `/health/ready` checks DB and both Redis. |
| S1-07 | Entry points | `apiServer.js`, `workerServer.js`, graceful SIGTERM. |
| S1-08 | Test harness | Vitest + Supertest + real-Postgres setup; one passing test each. |
| S1-09 | Frontend shell | Router, QueryClient, Axios instance, Tailwind, shadcn (`tsx: false`), layout, 404. |
| S1-10 | CI | GitHub Actions: lint, unit, integration (Postgres + Redis services), frontend build. |

Scenarios: 12.7.13, 12.7.14 (foundations).

### Sprint 2 — Auth and RBAC

| ID | Item | Done when |
|---|---|---|
| S2-01 | `users`, `refresh_tokens` | Case-insensitive unique email; roles `CUSTOMER`, `ADMIN` (+ `THEATRE_STAFF` if D12 approved). |
| S2-02 | Register / login | Argon2id; generic login errors. |
| S2-03 | Refresh rotation | New token each refresh; reuse revokes family (D13). |
| S2-04 | Logout, `/auth/me` | Logout revokes token and clears cookie. |
| S2-05 | Cookie + CSRF | Per R18. |
| S2-06 | `authenticate`, `authorize(role)` | Unit tests for every role/path combo. |
| S2-07 | Auth rate limits | Login/register/refresh per IP and account, Redis-backed. |
| S2-08 | `audit_logs` | `audit.record({actor, action, entity, before, after})`; role changes recorded. |
| S2-09 | Frontend auth | RHF + Zod forms, `AuthContext`, single-flight refresh interceptor, protected/admin routes. |

Scenarios: 12.7.1–12.7.4, 12.7.7, 12.8.7.

### Sprint 3 — Catalogue

| ID | Item | Done when |
|---|---|---|
| S3-01 | Movies | CRUD + archive; status from release date; duplicates rejected (D17); no hard delete if shows reference it. |
| S3-02 | Cities, theatres | Theatre has city + IANA timezone (validated with Luxon); delete blocked with dependents. |
| S3-03 | Screens, seats | Bulk layout (rows × cols, categories `STANDARD`/`PREMIUM`/`RECLINER`, aisles, disabled); `(screen_id, layout_version, row_label, seat_number)` unique, so S3-04 can add a layout version. |
| S3-04 | Layout replace | New layout version (old seats kept for history); audited. The future-shows guard moved to S4-11 (owner-approved 2026-12-16): `show_seats` does not exist yet. |
| S3-05 | Public catalogue API | Paginated list with search, city/language/status filters; detail. |
| S3-06 | Catalogue cache | Read-through Redis with TTL, invalidated on writes; DB fallback when Redis is down. |
| S3-07 | Admin UI | Movie/theatre/screen forms; simple seat-layout builder. |
| S3-08 | Customer UI | Home with city picker, listing, detail, poster fallback. |

Scenarios: 12.1.1–12.1.8, 12.3.14, 12.3.15, 12.6.11, 12.7.10, 12.8.2, 12.8.3.

### Sprint 4 — Shows, Inventory, Browse

| ID | Item | Done when |
|---|---|---|
| S4-01 | `shows` | `timestamptz` times; `blocked_until`; status per R16; `version` column. |
| S4-02 | Overlap constraint | Per R21; concurrency test shows two overlapping inserts cannot both commit. |
| S4-03 | Create show | Rejects past starts; end time via Luxon (midnight, DST). Also rejects (owner-approved 2026-12-17): a start within the D2 cutoff, and a start before the movie's release date on the theatre's clock. |
| S4-04 | `show_pricing` | Price > 0 CHECK. |
| S4-05 | `show_seats` | Generated in the same transaction; `(show_id, seat_id)` unique; price snapshot. |
| S4-06 | `isBookable(show, now)` | Unit tests for timezone, DST, cutoff edges (D2). |
| S4-07 | Edit / reschedule | `version` check, stale → 409; overlap recheck. |
| S4-08 | Show listing | `GET /movies/:id/shows?city&date` grouped by theatre; `GET /shows/:id`. Also apply the `cityId` filter of `GET /movies` (accepted with no effect since S3-05, owner-approved 2026-12-17): keep only movies with bookable shows in that city (12.1.3). Also (owner-approved 2026-12-18): a theatre's timezone cannot change while it has a non-cancelled show that has not ended (409). |
| S4-09 | Seat map | `GET /shows/:id/seats`: layout + status, never who holds it. |
| S4-10 | Customer UI | Showtimes in theatre timezone; read-only seat map. |
| S4-11 | Layout-change guard (from S3-04) | In the layout replace transaction: lock future shows' `show_seats`; any held/booked → 409, nothing changes; otherwise rebuild those shows' `show_seats` on the new layout. Started/past shows untouched. Also (owner-approved 2026-12-21): a future show with no price for a seat category the new layout sells → 409 `SHOW_PRICE_MISSING`, nothing changes (prices are never invented). |
| S4-12 | Admin show UI (owner-approved 2026-12-22) | On the screen page: list the screen's shows that have not ended (`GET /admin/shows?screenId=`, with `version`), schedule a show (movie, theatre-local start, price per category the screen sells), reschedule (new start + reason, sends `version`; 409s shown). Minimal UI. |

Scenarios: 12.1.3, 12.2.1–12.2.3, 12.2.8–12.2.12, 12.8.1, 12.8.5, 12.8.8.

### Sprint 5 — Reservation Engine (most critical)

| ID | Item | Done when |
|---|---|---|
| S5-01 | `reservations`, `reservation_seats` | Reference, `expires_at`, status, price snapshot; indexes `(user_id, created_at)`, `(status, expires_at)`. |
| S5-02 | Reservation state machine | Central transition map per spec §11; illegal → error; every edge tested. |
| S5-03 | `POST /reservations` | Per spec §8.2 and `CLAUDE.md` §4.2: short transaction, `FOR UPDATE` by `seat_id`, all-or-nothing. |
| S5-04 | Limits | D3, D4, per-user rate limit. |
| S5-05 | Idempotency middleware | Per R3; replay returns the stored response. |
| S5-06 | Lock handling | `lock_timeout`; max 3 retries with jitter on `40P01`/`55P03` only. |
| S5-07 | `GET` / `DELETE /reservations/:id` | Owner only (others 404); DELETE idempotent. |
| S5-08 | Request-time expiry | Past `expires_at` treated as expired without waiting for a job. |
| S5-09 | Concurrency suite | N=50 same seat → 1 winner; one conflicting seat → 0 holds; opposite-order sets → no client-visible deadlock. |

Scenarios: 12.2.13 (part), 12.3.1, 12.3.2, 12.3.9–12.3.12, 12.3.16, 12.3.17, 12.7.8, 12.7.9, 12.7.12.

### Sprint 6 — Expiry, Workers, Reservation UI

| ID | Item | Done when |
|---|---|---|
| S6-01 | BullMQ bootstrap | Queues, worker processors; failed-job view behind admin auth. |
| S6-02 | Expiry job | Enqueued after commit, `jobId = reservation:{id}`, delay = `expires_at − now`. |
| S6-03 | Expiry processor | Locks, checks still `ACTIVE` and expired, releases only its own seats; rerun is a no-op. |
| S6-04 | Sweeper | Job Scheduler every minute; batches ≤ 500 with `SKIP LOCKED`. |
| S6-05 | Show lifecycle job | Every 5 min, ended shows → `COMPLETED`. |
| S6-06 | Redis-down | Enqueue failure still commits; sweeper recovers (tested). |
| S6-07 | Reservation UI | `selectedSeats` → reserve → countdown from server `expires_at` + clock offset; conflict/expired states; refetch on 409. |
| S6-08 | Concurrency tests | Expire vs cancel → one terminal state; duplicate expiry jobs → no double release. |

Scenarios: 12.2.4, 12.3.3–12.3.5, 12.3.7, 12.3.8, 12.3.13, 12.6.1, 12.6.2, 12.6.6–12.6.9.

### Sprint 7 — Payments

| ID | Item | Done when |
|---|---|---|
| S7-01 | `payments`, `payment_events`, `webhook_events` | Per R1, R8; gateway IDs unique; paise + currency. |
| S7-02 | Payment state machine | `CREATED`, `PENDING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, `REQUIRES_RECONCILIATION`; never moves backwards on out-of-order events. |
| S7-03 | `POST /payments/orders` | Idempotent per reservation; owner + `ACTIVE` + D6; amount from snapshot + fee (D9); Razorpay call outside any transaction. |
| S7-04 | Checkout UI | Razorpay Checkout → `POST /payments/verify` → poll `GET /payments/:id`; UI never declares success itself. |
| S7-05 | `/payments/verify` | Constant-time HMAC; never creates a booking. |
| S7-06 | Webhook | Raw body on this route only; signature check; dedupe; fast 2xx then enqueue; bad signature → 400, body not logged. |
| S7-07 | Amount/currency guard | Mismatch → `REQUIRES_RECONCILIATION` + alert; no booking. |
| S7-08 | Tests | Same webhook ×10 → one transition; `failed` then `captured` handled; tampered signature rejected. |

Scenarios: 12.4.3–12.4.5, 12.4.10, 12.4.14, 12.4.15.

### Sprint 8 — Booking Confirmation, Outbox, Late Payment

| ID | Item | Done when |
|---|---|---|
| S8-01 | `bookings`, `booking_seats`, `outbox_events` | Per R1, R2; seat snapshots (label, category, price). |
| S8-02 | Confirm booking | Spec §9.2 steps 5–10 in one transaction (lock reservation, then its seats in `seat_id` order); outbox rows written; idempotent. |
| S8-03 | Booking reference | D18; retry on unique collision. |
| S8-04 | Late payment | Capture on `EXPIRED`/`CANCELLED` reservation → no booking, refund `PENDING` (D5, R7). |
| S8-05 | Outbox publisher | Polls with `SKIP LOCKED`, dispatches, marks published, retries with backoff. |
| S8-06 | Payment reconciliation | Job Scheduler checks stale `CREATED`/`PENDING`/`REQUIRES_RECONCILIATION` against Razorpay. |
| S8-07 | Gateway down | Timeout/5xx leaves payment `PENDING` and schedules reconciliation; never `FAILED`. |
| S8-08 | Concurrency tests | Confirm vs expire → one wins; seat already booked → no double booking (index); duplicate confirm → no-op. |
| S8-09 | Confirmation UI | Pending / confirmed / failed-refund-initiated, with booking summary. |

Scenarios: 12.2.13 (part), 12.3.6, 12.4.1, 12.4.2, 12.4.6–12.4.9, 12.4.16, 12.5.1, 12.5.9, 12.6.3, 12.6.12.

### Sprint 9 — Cancellations and Refunds

| ID | Item | Done when |
|---|---|---|
| S9-01 | `refunds` + state machine | `PENDING`, `PROCESSING`, `SUCCEEDED`, `FAILED`, `REQUIRES_RECONCILIATION`; amount + reason. |
| S9-02 | Customer cancel | `POST /bookings/:id/cancel` with idempotency key; D7, D8; one transaction: booking cancelled, seats available, refund pending, outbox row. |
| S9-03 | Refund worker | Idempotent receipt; backoff; max retries → `REQUIRES_RECONCILIATION` + alert. |
| S9-04 | Refund reconciliation | Periodic gateway check; refund webhooks use the same state machine. |
| S9-05 | Admin show cancel | Show cancelled, holds released, bookings cancelled with 100% refund (D10); batched, resumable, audited. |
| S9-06 | Refund status | `GET /bookings/:id/refunds`; refund timeline on booking page. |
| S9-07 | Tests | Refund API failure retries then escalates; show-cancel job safe to rerun after a crash. |

Scenarios: 12.2.5, 12.2.7, 12.4.11, 12.4.12, 12.5.2, 12.5.3, 12.6.4, 12.6.7, 12.8.4, 12.8.6.

### Sprint 10 — Real-time and Notifications

| ID | Item | Done when |
|---|---|---|
| S10-01 | Socket.IO | On API process; token-authenticated handshake; validated `show:{id}` join; Redis adapter. |
| S10-02 | Events from outbox only | `seat:reserved`, `seat:released`, `seat:booked`, `show:cancelled`; seat IDs, statuses and `version` only. |
| S10-03 | Client resync | Refetch seat map on connect, reconnect and sequence gap. |
| S10-04 | `notifications` + worker | Attempts tracked; Nodemailer; backoff; failure never touches the booking. |
| S10-05 | Templates | Booking confirmed, show cancelled/rescheduled, refund initiated/completed. |
| S10-06 | Reschedule notification | Via outbox to affected bookings. |
| S10-07 | Tests | Two sessions see holds live; killed socket recovers; SMTP failure → retries then `FAILED`. |

Scenarios: 12.2.6, 12.5.7, 12.6.5, 12.7.11, 12.7.17.

### Sprint 11 — Tickets, History, Admin Tools

| ID | Item | Done when |
|---|---|---|
| S11-01 | Ticket issuance | Random token, only its hash stored; QR has no PII. |
| S11-02 | `GET /bookings/:id/ticket` | Owner only; retrievable any time. |
| S11-03 | `POST /tickets/scan` | Per R4; second scan and cancelled booking fail; forged token → 404 (D12). |
| S11-04 | Booking history | Paginated list + detail with snapshots, payment/refund badges. |
| S11-05 | Admin screens | Booking/payment search, reconciliation queue, failed jobs, audit log. |
| S11-06 | Admin overrides | Manual refund, correction, reschedule each need a reason + audit; confirmed bookings never edited in place. |
| S11-07 | Account deletion | D14. |
| S11-08 | Accessibility | Keyboard seat map with ARIA labels; mobile layouts; loading/empty/error states. |
| S11-09 | Playwright E2E | Customer: register → browse → reserve → pay → ticket → cancel → refund. Admin: movie → theatre → screen → show → cancel. |

Scenarios: 12.5.4–12.5.6, 12.5.8, 12.5.11, 12.7.15, 12.8.9.

### Sprint 12 — Production Hardening

| ID | Item | Done when |
|---|---|---|
| S12-01 | Dockerfiles | Multi-stage, non-root, separate `api`/`worker`; migrations as a deploy step. |
| S12-02 | CD | `main` → staging; tag → production; expand/contract migrations. |
| S12-03 | k6 load tests | Browse, seat map, contended reservations, socket fan-out; results recorded in `PROGRESS.md` with the environment. |
| S12-04 | Security review | OWASP ASVS L1/L2 checklist, `npm audit`, CSP, redaction and rate-limit checks. |
| S12-05 | Metrics and alerts | Latency/errors, queue backlog, failed jobs, conflicts, payment outcomes, reconciliation backlog. |
| S12-06 | Pool limits | Pool size, statement timeout, concurrency limits, exhaustion alert. |
| S12-07 | Backup | Managed Postgres PITR enabled; one restore tested. |
| S12-08 | Cleanup jobs | Purge expired idempotency keys and old notification attempts in batches; never booking/payment/audit data. |

Scenarios: 12.6.10, 12.6.13–12.6.15, 12.7.5, 12.7.6, 12.7.16, 12.7.18.

### Sprint 13 — Stabilization and Release

Fix staging bugs, run the full regression (unit, integration, concurrency, E2E), check spec §17 Definition of Done. Spare capacity absorbs slippage from Sprints 5–9.

**Not in v1:** 12.4.13 partial refund (D11), 12.5.10 booking modification.

---

## 5. Top Risks

| Risk | Mitigation |
|---|---|
| Double booking from a concurrency bug | Lock protocol in `CLAUDE.md` §4.2 + DB guards (R2) + concurrency suite in CI from Sprint 5. |
| Razorpay behaves differently than assumed | Spike against the test account at the start of Sprint 7; reconciliation job as safety net. |
| Cross-site cookies break login in production | R18 domain layout; test on staging in Sprint 2. |
| Sprints 5–9 slip | Sprint 13 buffer; keep to P0/P1 scope; push hardening extras to Sprint 12–13. |
| Scope creep | Spec §18 out-of-scope list enforced at sprint planning. |
