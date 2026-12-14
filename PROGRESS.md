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
