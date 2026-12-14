import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { checkDatabase, closeDatabase } from '../../src/config/database.js';
import { createLogger } from '../../src/config/logger.js';
import {
  closeRedis,
  connectRedis,
  pingRedis,
  redisCache,
  redisQueue,
} from '../../src/config/redis.js';

const logger = createLogger();
const corsOrigins = ['http://localhost:5173'];
const realChecks = {
  database: checkDatabase,
  redisCache: () => pingRedis(redisCache),
  redisQueue: () => pingRedis(redisQueue),
};

let app;

beforeAll(async () => {
  await connectRedis(logger);
  app = createApp({ logger, corsOrigins, readinessChecks: realChecks });
});

afterAll(async () => {
  await closeDatabase();
  await closeRedis();
});

describe('health endpoints (real PostgreSQL and Redis)', () => {
  it('GET /health/live returns 200', async () => {
    const res = await request(app).get('/health/live');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { status: 'ok' } });
  });

  it('GET /health/ready returns 200 when the database and both Redis instances answer', async () => {
    const res = await request(app).get('/health/ready');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        checks: { database: 'ok', redisCache: 'ok', redisQueue: 'ok' },
      },
    });
  });

  it('GET /health/ready returns 503 and names the failing dependency without leaking the error', async () => {
    const failingApp = createApp({
      logger,
      corsOrigins,
      readinessChecks: {
        ...realChecks,
        redisQueue: async () => {
          throw new Error('ECONNREFUSED redis://secret-host:6381');
        },
      },
    });

    const res = await request(failingApp).get('/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.data).toEqual({
      status: 'unavailable',
      checks: { database: 'ok', redisCache: 'ok', redisQueue: 'fail' },
    });
    expect(JSON.stringify(res.body)).not.toContain('secret-host');
  });

  it('GET /health/ready fails a check that hangs instead of hanging itself', async () => {
    const hangingApp = createApp({
      logger,
      corsOrigins,
      readinessChecks: { database: () => new Promise(() => {}) },
    });

    const res = await request(hangingApp).get('/health/ready');

    expect(res.status).toBe(503);
    expect(res.body.data.checks.database).toBe('fail');
  });
});

describe('request context and errors', () => {
  it('returns the NOT_FOUND envelope with a generated request ID', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: 'NOT_FOUND' });
    expect(res.body.error.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers['x-request-id']).toBe(res.body.error.requestId);
  });

  it('reuses a safe incoming X-Request-Id', async () => {
    const res = await request(app).get('/health/live').set('X-Request-Id', 'trace-abc-123');
    expect(res.headers['x-request-id']).toBe('trace-abc-123');
  });

  it('replaces an unsafe incoming X-Request-Id', async () => {
    const res = await request(app).get('/health/live').set('X-Request-Id', 'bad id\twith spaces');
    expect(res.headers['x-request-id']).not.toBe('bad id\twith spaces');
    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('returns INVALID_JSON for a malformed body', async () => {
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send('{"broken":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_JSON');
  });

  it('returns PAYLOAD_TOO_LARGE above the 100 kB body limit', async () => {
    const res = await request(app)
      .post('/api/v1/anything')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify({ blob: 'x'.repeat(110 * 1024) }));

    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
});

describe('security headers and CORS', () => {
  it('sets helmet headers and hides X-Powered-By', async () => {
    const res = await request(app).get('/health/live');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['content-security-policy']).toBeDefined();
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('allows the configured origin with credentials', async () => {
    const res = await request(app).get('/health/live').set('Origin', 'http://localhost:5173');
    expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an unknown origin', async () => {
    const res = await request(app).get('/health/live').set('Origin', 'https://evil.example');
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
