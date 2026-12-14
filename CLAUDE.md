# CLAUDE.md — FlickBook Engineering & AI Rules

This file governs all AI-assisted planning, design, coding, and review in `flickbook`.

## 1. Canonical Sources & Current Gate

- **Canonical specification:** [Movie_Ticket_Booking_Project_Specification.md](./Movie_Ticket_Booking_Project_Specification.md) — single source of truth for architecture, rules, invariants, and scope.
- **Sprint & review guide:** [Movie_Ticket_Booking_Sprint_Plan.md](./Movie_Ticket_Booking_Sprint_Plan.md) — decided spec fixes (`R1–R24`), approved business decisions (`D1–D18`), the per-slice build order, and the Sprint 0–13 backlog.
- **No extra documents:** design lives in code, migrations, tests, and `docs/design/openapi.yaml`. Do not create new markdown docs or diagrams; write an ADR only when deviating from the spec.
- **Progress tracking:** `PROGRESS.md` (create at Sprint 1 start; update at the end of every task/sprint).
- **Current gate:** Sprint 0 is complete (D1–D18 approved 2026-12-14). Coding proceeds sprint by sprint per the Sprint Plan. There are no separate design files: tables and state machines go straight into migrations and code from spec §7, §8–§9, §11 and §4 below. The OpenAPI contract grows one endpoint per slice.

---

## 2. Fixed Architecture & Tech Stack

Do not alter the stack, architecture, or scope without an explicit ADR and owner approval. Do not add any new package without stating why it is needed and what responsibility it owns.

- **Architecture:** Modular Monolith (`backend/` + `frontend/` in one repo). Separate `apiServer.js` and `workerServer.js` entry points sharing `backend/src/` modules, both supporting graceful `SIGTERM` shutdown.
- **Language:** **JavaScript (ES6+ ESM, `"type": "module"`) ONLY — NO TypeScript** anywhere (including shadcn/ui: configure `tsx: false` in `components.json`), unless the owner explicitly reverses this rule.
- **Backend (`Node.js 24 LTS`):**
  - HTTP & validation: `express`, `zod` (requests + `config/env.js` boot validation), `helmet`, `cors`, `cookie-parser`.
  - Database: `postgresql 17+` (`btree_gist` extension), `sequelize`, `pg`, `pg-hstore`, **`umzug` migrations** (**BANNED:** `sequelize.sync()`). Use parameterized raw SQL for row locks and specialized queries.
  - Auth & security: `argon2` (Argon2id), `jsonwebtoken`, `express-rate-limit` + `rate-limit-redis`.
  - Cache, queues, cron, real-time: `ioredis` + `redis 7.4+` (separate cache instance vs `noeviction` queue instance), `bullmq` (queues + Job Schedulers — **no `node-cron`**), `socket.io` + `@socket.io/redis-adapter`.
  - Domain & I/O: `razorpay` (test mode initially), `luxon` (IANA timezone/DST math), `qrcode`, `nodemailer`, `pino` + `pino-http` (with secret/token redaction).
  - Tests: `vitest`, `supertest`, real PostgreSQL (`postgres-test` / Testcontainers).
- **Frontend:**
  - Core: `react@19`, `react-dom`, `vite`, `react-router`.
  - State & forms: `@tanstack/react-query` (server state), React `useState`/`useReducer`/Context (transient UI/session state only — **NO Redux**), URL search params (filters, city, pagination), `react-hook-form` + `zod` + `@hookform/resolvers`.
  - UI & networking: `tailwindcss`, `shadcn/ui` (Radix primitives), `axios` (single-flight refresh interceptor), `socket.io-client`, `luxon`, `qrcode.react`.
  - Tests: `vitest`, `@testing-library/react`, `@testing-library/user-event`, `msw`, `@playwright/test`.
- **Explicitly Out of Scope (v1):** Microservices, Kubernetes, multi-region active-active, Kafka, DB sharding, non-movie bookings (events/concerts/flights/hotels), AI recommendations, multiple payment gateways, real-money production payments before security/compliance review, coupons/loyalty/referrals, partial refunds (`D11`), customer booking modification (`12.5.10`).

---

## 3. Codebase Structure & Layering Rules

### Backend (`backend/src/`)
- Request flow: `Route -> Middleware -> Controller -> Service -> Repository -> PostgreSQL`.
  - **Routes:** HTTP method, path, middleware wiring, controller binding only. No business logic.
  - **Middleware:** Auth (`authenticate`, `authorize`), Zod `validate`, rate limiting, `requestContext` (correlation ID), `errorHandler`, idempotency.
  - **Controllers:** Parse validated input, call service, format HTTP response envelope. No booking/payment rules.
  - **Services:** Domain workflows, business rules, transaction boundaries, post-commit outbox/queue scheduling.
  - **Repositories:** Focused Sequelize / parameterized raw SQL persistence only. No HTTP or business decisions.
  - **Models:** Schema mapping only; database constraints are mandatory and never replaced by model validations.
- **Module boundaries:** Domain modules live under `backend/src/modules/<domain>/`. Communicate through explicit service interfaces or outbox/domain events — **never** import another module's internal repository or model directly. Do not create empty boilerplate files a module does not need.

### Frontend (`frontend/src/`)
- Organize by feature under `frontend/src/features/<feature>/` (each owns its pages, components, hooks, API functions, and Zod schemas). Avoid giant components and a single global API file.
- Keep `selectedSeats` (local UI selection), `reservation` (server hold with `expires_at`), and `bookedSeats` (confirmed) strictly distinct.

---

## 4. Non-Negotiable Domain & Data-Integrity Invariants

1. **PostgreSQL is the single source of truth** for shows, seat availability, reservations, bookings, payments, and refunds. Redis loss or eviction must **never** permit double booking.
2. **Seat-claim invariant (`R2`):**
   - Multi-seat reservation (`POST /reservations`) is atomic all-or-nothing in a short PostgreSQL transaction.
   - Lock `show_seats` rows with `SELECT ... FOR UPDATE` in deterministic **`seat_id` ascending order**, with `lock_timeout` set and bounded retries (max 3 with jitter) only on SQLSTATE `40P01` (deadlock) and `55P03` (lock timeout).
   - Enforce a second database-level guard: partial unique index on `booking_seats(show_seat_id) WHERE status = 'CONFIRMED'`.
   - Reclaim/treat `ACTIVE` reservations past `expires_at` as expired at request time even if the expiration worker/sweeper has not run yet.
3. **Never keep a DB transaction open during external I/O** (Razorpay API calls, Nodemailer/SMTP, HTTP calls).
4. **Never trust client state** for seat availability, reservation ownership, prices, discounts/fees, or payment success. Compute all amounts server-side from price snapshots.
5. **Money & Timestamps:**
   - Store all money as integer **paise** (never floating point).
   - Store all timestamps in **UTC** (`timestamptz`). Store theatre timezones as IANA strings and use **Luxon** for scheduling, midnight-crossing, DST, cutoff, and display conversions.
6. **Show scheduling & bookability:**
   - Prevent screen overlaps in PostgreSQL using a GiST exclusion constraint on a stored `blocked_until` column (`end_time` + cleaning buffer `D15`, computed with Luxon): `EXCLUDE USING gist (screen_id WITH =, tstzrange(start_time, blocked_until, '[)') WITH &&) WHERE (status <> 'CANCELLED')`, plus `CHECK (start_time < end_time AND end_time <= blocked_until)`. Never put `end_time + interval` inside the constraint: PostgreSQL rejects it (`42P17`, not IMMUTABLE).
   - Derive bookability (`status = 'SCHEDULED' AND now < start_time - cutoff`); do not store redundant `BOOKING_OPEN`/`BOOKING_CLOSED` status.
7. **Payments, Webhooks & Late Payments (`R1`, `R7`, `R8`):**
   - `payments.reservation_id` is `NOT NULL`; `payments.booking_id` is nullable until confirmation; `bookings.reservation_id` is `UNIQUE`.
   - Use raw-body parsing **only** on the Razorpay webhook route; verify signatures with constant-time HMAC-SHA256; deduplicate via `webhook_events` `UNIQUE (gateway, event_id)` (fallback to raw-body hash only if header absent).
   - Never let a client callback (`/payments/verify`) create a booking directly; only verified payment + locked `ACTIVE` non-expired reservation + verified amount/currency/ownership confirms a booking.
   - Amount/currency mismatches or ambiguous gateway timeouts/5xx go to `REQUIRES_RECONCILIATION` or `PENDING` (never guess `FAILED`).
   - Late payment after reservation expiry or cancellation (`D5`, `R7`) must **auto-refund** and never steal seats or double-book.
8. **Transactional Outbox & Real-Time (`R5`, `S10`):**
   - Write `outbox_events` in the same DB transaction as state changes. Emit Socket.IO events (`show:{showId}`) and enqueue notifications **only after commit** via the outbox publisher.
   - Socket payloads carry seat IDs, statuses, and per-show sequence `version` only — **no PII**. Clients treat sockets as invalidation hints and refetch on connect/reconnect/sequence gap.
9. **Idempotency & State Machines:**
   - Centralize allowed states and transitions for shows, reservations, bookings, payments, and refunds; reject illegal transitions.
   - Persist idempotency keys in `idempotency_keys` (`UNIQUE (scope, user_id, key)`); return `422 IDEMPOTENCY_KEY_REUSED` if the `request_hash` differs.
10. **Security, Privacy & Audit:**
    - Never hard-delete historical bookings, payments, refunds, completed shows, or audit logs (anonymize PII on account deletion per `D14`).
    - Refresh tokens: `HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth` cookie with rotation + reuse family revocation, plus `Origin` check and double-submit CSRF token on `/auth/refresh` and `/auth/logout` (`R18`). Keep access tokens in memory only.
    - Redact passwords, tokens, cookies, and gateway secrets in Pino logs. Record `audit_logs` for admin overrides, role changes, show cancellations/reschedules, and manual refunds.

---

## 5. Business Rules Policy

- Policies `D1–D18` in [Movie_Ticket_Booking_Sprint_Plan.md](./Movie_Ticket_Booking_Sprint_Plan.md) §2 were **approved by the project owner on 2026-12-14**. Changing any of them needs owner approval and an update to that table. Read values from config, never hard-code them.
- Never invent an unapproved business rule. If a requirement is ambiguous or conflicts with the canonical spec, state the conflict and ask **one focused question** before implementing.

---

## 6. Testing & Verification Standards

- **Never mock PostgreSQL** for transaction, row-locking, constraint, or concurrency tests — run against real PostgreSQL (`postgres-test`).
- **Concurrency suite (mandatory & serial):** Whenever modifying `reservations`, `payments`, `bookings`, or `refunds`, run the concurrency suite verifying: `N=50` single-seat contention (1 winner), partial multi-seat unavailability (0 holds), opposite-order multi-seat deadlocks (no client failure), confirm vs expire race, duplicate webhooks/expiration jobs, and late-payment non-double-booking.
- **Frontend:** Vitest + Testing Library + MSW for component/hook tests; Playwright for E2E flows.
- **Load tests:** Use `k6` in `load-tests/`; never claim throughput or concurrency numbers unless measured in a documented environment.
- **Definition of Done:** Every migration has a down-migration (or documented reason); OpenAPI (`docs/design/openapi.yaml`) matches code; `PROGRESS.md` is updated; no unlinked `TODO`s; all checks are executed and actual outputs reported (never claim completion without passing code and tests).

---

## 7. AI Working Protocol

1. **Inspect before editing:** Read relevant spec sections and existing files first. Never overwrite working code without understanding it.
2. **Work in vertical slices:** Propose a small plan, implement one coherent vertical slice at a time (no uncontrolled code dumps), with migrations, tests, and doc updates together.
3. **Branching:** Short-lived `feat/<sprint-id>-<slug>` branches into `main`.
4. **Design flaws:** If implementation exposes a flaw in the spec, stop, explain it, and propose an ADR in `docs/adr/` rather than silently altering architecture.
5. **Substantial implementation response order** (Spec §1.2):
   1. Understanding
   2. Existing architecture impact
   3. Design
   4. Data changes (schema, migrations, indexes, constraints)
   5. Implementation
   6. Failure cases
   7. Tests
   8. Verification (actual command outputs)
   9. Documentation updates
