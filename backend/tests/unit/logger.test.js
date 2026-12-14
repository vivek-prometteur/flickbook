import { Writable } from 'node:stream';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { redactPaths } from '../../src/config/logger.js';

// Scenario 12.7.13: secrets must never reach the logs.
function captureLogger() {
  const lines = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(JSON.parse(chunk.toString()));
      callback();
    },
  });
  const logger = pino({ redact: { paths: redactPaths, censor: '[REDACTED]' } }, stream);
  return { logger, lines };
}

describe('logger redaction', () => {
  it('redacts auth headers, cookies and CSRF/webhook headers', () => {
    const { logger, lines } = captureLogger();
    logger.info({
      req: {
        headers: {
          authorization: 'Bearer abc.def.ghi',
          cookie: 'refresh_token=xyz',
          'x-csrf-token': 'csrf-value',
          'x-razorpay-signature': 'sig-value',
          'user-agent': 'vitest',
        },
      },
      res: { headers: { 'set-cookie': 'refresh_token=new' } },
    });

    const [line] = lines;
    expect(line.req.headers).toMatchObject({
      authorization: '[REDACTED]',
      cookie: '[REDACTED]',
      'x-csrf-token': '[REDACTED]',
      'x-razorpay-signature': '[REDACTED]',
      'user-agent': 'vitest',
    });
    expect(line.res.headers['set-cookie']).toBe('[REDACTED]');
  });

  it('redacts passwords, tokens and secrets at the top level and one level deep', () => {
    const { logger, lines } = captureLogger();
    logger.info({
      password: 'p1',
      refreshToken: 'r1',
      body: { password: 'p2', newPassword: 'p3', email: 'a@b.c' },
      gateway: { keySecret: 'k1', webhookSecret: 'w1', apiKey: 'a1' },
    });

    const serialized = JSON.stringify(lines[0]);
    for (const secret of ['p1', 'p2', 'p3', 'r1', 'k1', 'w1', 'a1']) {
      expect(serialized).not.toContain(`"${secret}"`);
    }
    expect(lines[0].body.email).toBe('a@b.c');
  });
});
