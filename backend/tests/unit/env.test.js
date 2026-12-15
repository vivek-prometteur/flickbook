import { describe, expect, it } from 'vitest';
import { parseEnv } from '../../src/config/env.js';

const valid = {
  DATABASE_URL: 'postgres://u:p@localhost:5432/db',
  REDIS_CACHE_URL: 'redis://localhost:6379',
  REDIS_QUEUE_URL: 'redis://localhost:6380',
  CORS_ORIGINS: 'http://localhost:5173, https://app.example.com',
  JWT_ACCESS_SECRET: 'test-only-secret-test-only-secret-0000',
  CSRF_SECRET: 'test-only-csrf-secret-test-only-csrf-0000',
};

describe('parseEnv', () => {
  it('applies defaults and splits CORS origins', () => {
    const env = parseEnv(valid);
    expect(env.NODE_ENV).toBe('development');
    expect(env.PORT).toBe(4000);
    expect(env.CORS_ORIGINS).toEqual(['http://localhost:5173', 'https://app.example.com']);
  });

  it('coerces numeric values from strings', () => {
    expect(parseEnv({ ...valid, PORT: '8080' }).PORT).toBe(8080);
  });

  it('returns a frozen object', () => {
    expect(Object.isFrozen(parseEnv(valid))).toBe(true);
  });

  it('fails when a required value is missing', () => {
    const { DATABASE_URL: _omit, ...missing } = valid;
    expect(() => parseEnv(missing)).toThrow(/DATABASE_URL/);
  });

  it('fails on an invalid URL, port or enum value', () => {
    expect(() => parseEnv({ ...valid, REDIS_QUEUE_URL: 'not a url' })).toThrow(/REDIS_QUEUE_URL/);
    expect(() => parseEnv({ ...valid, PORT: '70000' })).toThrow(/PORT/);
    expect(() => parseEnv({ ...valid, NODE_ENV: 'staging' })).toThrow(/NODE_ENV/);
  });

  it('fails when CORS_ORIGINS is empty or contains a non-URL', () => {
    expect(() => parseEnv({ ...valid, CORS_ORIGINS: ' , ' })).toThrow(/CORS_ORIGINS/);
    expect(() => parseEnv({ ...valid, CORS_ORIGINS: 'localhost' })).toThrow(/CORS_ORIGINS/);
  });
});
