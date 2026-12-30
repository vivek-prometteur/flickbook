# Production images of the backend (S12-01). Build from the repository root (npm workspaces share one
# lockfile there):
#   docker build -f backend/Dockerfile --target api    -t flickbook-api .
#   docker build -f backend/Dockerfile --target worker -t flickbook-worker .
# Configuration comes only from environment variables (backend/.env.example); a missing one stops the
# container at start.
#
# Migrations are a deploy step of their own, run once before the new version starts, never by the
# containers themselves (several start at the same time):
#   docker run --rm --env-file <file> flickbook-api node src/database/migrate.js up
#
# Give a container longer to stop than SHUTDOWN_TIMEOUT_MS (10 s), e.g. 15 s: Docker's default is
# also 10 s and would cut the shutdown off.

FROM node:24-alpine AS dependencies
WORKDIR /app
# npm checks the lockfile against every workspace, so the frontend's package.json is needed too.
COPY package.json package-lock.json ./
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci --omit=dev --workspace=backend --no-audit --no-fund \
  && rm -rf frontend node_modules/@flickbook

FROM node:24-alpine AS base
ENV NODE_ENV=production
WORKDIR /app/backend
# Owned by root, run as "node": the process cannot change its own code.
COPY --from=dependencies /app /app
COPY backend/src src
USER node

FROM base AS worker
CMD ["node", "src/workerServer.js"]

# Last, so it is also what a build without --target makes.
FROM base AS api
EXPOSE 4000
# Liveness only: a restart does not help while PostgreSQL or Redis is down. Load balancers use
# /health/ready.
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT:-4000}/health/live" || exit 1
CMD ["node", "src/apiServer.js"]
