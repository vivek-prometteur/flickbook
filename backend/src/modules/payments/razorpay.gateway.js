// Razorpay API client (S7-03). The only file that talks to the Razorpay API.
//
// Every call runs OUTSIDE any database transaction (CLAUDE.md §4.3) and ends in one of:
// - a result;
// - GatewayError kind REFUSED: Razorpay answered with a 4xx (other than 429), so the request
//   was definitely not carried out (bad request, auth) → the caller may mark it FAILED;
// - GatewayError kind AMBIGUOUS: timeout, network error, 429 or 5xx: it may or may not have
//   happened at Razorpay → never FAILED, the caller records REQUIRES_RECONCILIATION (§4.7);
// - GatewayError kind NOT_CONFIGURED: no keys; nothing was sent.
// Keys and responses are never logged here.
import Razorpay from 'razorpay';
import { env } from '../../config/env.js';

export const GatewayErrorKind = Object.freeze({
  REFUSED: 'REFUSED',
  AMBIGUOUS: 'AMBIGUOUS',
  NOT_CONFIGURED: 'NOT_CONFIGURED',
});

export class GatewayError extends Error {
  /**
   * @param {string} kind One of GatewayErrorKind.
   * @param {{ httpStatus?: number, gatewayCode?: string, reason?: string, cause?: unknown }} info
   *   Safe to store in payment_events.details (no secrets, no PII).
   */
  constructor(kind, { httpStatus, gatewayCode, reason, cause } = {}) {
    super(`Razorpay ${kind}${httpStatus ? ` (HTTP ${httpStatus})` : ''}`, { cause });
    this.name = 'GatewayError';
    this.kind = kind;
    this.httpStatus = httpStatus;
    this.gatewayCode = gatewayCode;
    this.reason = reason;
  }
}

let client;

/** True when keys are configured (test keys only, see env.js). */
export function isGatewayConfigured() {
  return Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
}

/** Public key id for the browser Checkout (never the secret). */
export function publicKeyId() {
  return env.RAZORPAY_KEY_ID;
}

function getClient() {
  if (!isGatewayConfigured()) throw new GatewayError(GatewayErrorKind.NOT_CONFIGURED);
  if (!client) {
    client = new Razorpay({ key_id: env.RAZORPAY_KEY_ID, key_secret: env.RAZORPAY_KEY_SECRET });
    // The SDK's axios instance has no timeout by default; a hung call would hold the request.
    client.api.rq.defaults.timeout = env.RAZORPAY_TIMEOUT_MS;
  }
  return client;
}

/**
 * Second guard behind the axios timeout: axios did not apply its timeout when the request went
 * through an HTTPS_PROXY that never answered (seen in S7-03 checks). Rejects with no
 * statusCode, so the call counts as AMBIGUOUS; the SDK call itself is not cancelled.
 */
function withDeadline(promise) {
  let timer;
  const deadline = new Promise((resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('Razorpay call exceeded its deadline')),
      env.RAZORPAY_TIMEOUT_MS + 1000,
    );
  });
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
}

/**
 * Maps whatever the SDK threw to a GatewayError. The SDK rethrows HTTP errors as
 * `{ statusCode, error: { code, description } }`; on a timeout or network error it fails inside
 * its own error handler (no response) with a TypeError, so anything without a numeric
 * statusCode is AMBIGUOUS.
 */
function toGatewayError(error) {
  const httpStatus = typeof error?.statusCode === 'number' ? error.statusCode : undefined;
  const gatewayCode = typeof error?.error?.code === 'string' ? error.error.code : undefined;
  if (httpStatus === undefined) {
    return new GatewayError(GatewayErrorKind.AMBIGUOUS, { reason: 'no_response', cause: error });
  }
  if (httpStatus >= 400 && httpStatus < 500 && httpStatus !== 429) {
    return new GatewayError(GatewayErrorKind.REFUSED, { httpStatus, gatewayCode, cause: error });
  }
  return new GatewayError(GatewayErrorKind.AMBIGUOUS, {
    httpStatus,
    gatewayCode,
    reason: 'http_status',
    cause: error,
  });
}

/**
 * Creates a Razorpay order.
 * @param {{ amountPaise: number, currency: string, receipt: string,
 *   notes: Record<string, string> }} order receipt ≤ 40 chars (our payment id); notes: ids only.
 * @returns {Promise<{ orderId: string, amountPaise: number, currency: string, status: string }>}
 * @throws {GatewayError}
 */
export async function createOrder({ amountPaise, currency, receipt, notes }) {
  const razorpay = getClient();
  try {
    const order = await withDeadline(
      razorpay.orders.create({ amount: amountPaise, currency, receipt, notes }),
    );
    return {
      orderId: order.id,
      amountPaise: order.amount,
      currency: order.currency,
      status: order.status,
    };
  } catch (error) {
    throw toGatewayError(error);
  }
}
