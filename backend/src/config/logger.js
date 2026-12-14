import pino from 'pino';
import { env } from './env.js';

// Anything matching these paths is replaced with [REDACTED] before a log line is written (12.7.13).
export const redactPaths = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'req.headers["x-razorpay-signature"]',
  'res.headers["set-cookie"]',
  'password',
  'token',
  'accessToken',
  'refreshToken',
  'secret',
  '*.password',
  '*.newPassword',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.secret',
  '*.apiKey',
  '*.keySecret',
  '*.webhookSecret',
];

export function createLogger(options = {}) {
  return pino({
    level: env.LOG_LEVEL,
    base: { service: options.service ?? 'api' },
    redact: { paths: redactPaths, censor: '[REDACTED]' },
    timestamp: pino.stdTimeFunctions.isoTime,
    // Readable output in local development only; production logs stay as JSON lines.
    transport:
      env.NODE_ENV === 'development'
        ? { target: 'pino-pretty', options: { colorize: true, translateTime: 'SYS:HH:MM:ss' } }
        : undefined,
    ...options.pino,
  });
}

export const logger = createLogger();
