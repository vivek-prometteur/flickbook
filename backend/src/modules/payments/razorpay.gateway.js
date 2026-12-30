// Razorpay API client (S7-03). The only file that talks to the Razorpay API.
//
// Every call runs OUTSIDE any database transaction (CLAUDE.md §4.3) and ends in one of:
// - a result;
// - GatewayError kind REFUSED: Razorpay answered with a 4xx (other than 408 and 429), so the
//   request was definitely not carried out (bad request, auth) → the caller may mark it FAILED;
// - GatewayError kind AMBIGUOUS: timeout, network error, 408, 429, 5xx or an answer we cannot
//   read: it may or may not have happened at Razorpay → never FAILED (§4.7, S8-07);
// - GatewayError kind NOT_CONFIGURED: no keys; nothing was sent.
// Keys and responses are never logged here.
import { createHmac, timingSafeEqual } from 'node:crypto';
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
    if (env.RAZORPAY_API_BASE_URL) client.api.rq.defaults.baseURL = env.RAZORPAY_API_BASE_URL;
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

/** 4xx answers that say nothing about the request itself: timeout, rate limit. */
const UNCLEAR_4XX = [408, 429];

/**
 * A 2xx answer without the entity we asked for (e.g. a proxy's HTML page during an outage) is no
 * answer at all; read as data it would look like an amount or order mismatch (S8-07).
 */
function requireEntity(entity) {
  if (typeof entity?.id !== 'string') {
    throw new GatewayError(GatewayErrorKind.AMBIGUOUS, { reason: 'invalid_response' });
  }
  return entity;
}

/**
 * Maps whatever the SDK threw to a GatewayError. The SDK rethrows HTTP errors as
 * `{ statusCode, error: { code, description } }`; on a timeout or network error it fails inside
 * its own error handler (no response) with a TypeError, so anything without a numeric
 * statusCode is AMBIGUOUS.
 */
function toGatewayError(error) {
  if (error instanceof GatewayError) return error;
  const httpStatus = typeof error?.statusCode === 'number' ? error.statusCode : undefined;
  const gatewayCode = typeof error?.error?.code === 'string' ? error.error.code : undefined;
  if (httpStatus === undefined) {
    return new GatewayError(GatewayErrorKind.AMBIGUOUS, { reason: 'no_response', cause: error });
  }
  if (httpStatus >= 400 && httpStatus < 500 && !UNCLEAR_4XX.includes(httpStatus)) {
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
    const order = requireEntity(
      await withDeadline(razorpay.orders.create({ amount: amountPaise, currency, receipt, notes })),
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

/**
 * Checks the signature Razorpay Checkout returns to the browser after a payment (S7-05; Razorpay
 * docs: HMAC-SHA256 of `<order_id>|<payment_id>` with the key secret, hex). The caller passes
 * OUR stored order id, never the one the browser sent. Compared in constant time; a value of
 * another length or not hex is simply invalid. Proves only that Razorpay issued this payment id
 * for this order, not that money was captured.
 * @param {{ orderId: string, paymentId: string, signature: string }} params
 * @returns {boolean}
 */
export function verifyCheckoutSignature({ orderId, paymentId, signature }) {
  if (!isGatewayConfigured()) throw new GatewayError(GatewayErrorKind.NOT_CONFIGURED);
  const expected = createHmac('sha256', env.RAZORPAY_KEY_SECRET)
    .update(`${orderId}|${paymentId}`)
    .digest();
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

/** True when the webhook secret is configured (S7-06). */
export function isWebhookConfigured() {
  return Boolean(env.RAZORPAY_WEBHOOK_SECRET);
}

/**
 * Checks a webhook's `X-Razorpay-Signature` (S7-06; Razorpay docs: HMAC-SHA256 of the raw
 * request body with the webhook secret, hex). Must be given the exact bytes received, never a
 * re-serialized body. Compared in constant time; a missing, short or non-hex value is invalid.
 * @param {Buffer} rawBody
 * @param {string | undefined} signature
 * @returns {boolean}
 */
export function verifyWebhookSignature(rawBody, signature) {
  if (!isWebhookConfigured()) throw new GatewayError(GatewayErrorKind.NOT_CONFIGURED);
  if (typeof signature !== 'string' || !/^[0-9a-f]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET).update(rawBody).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
}

/**
 * Maps a Razorpay payment entity (API response or webhook payload) to the fields we use.
 * @returns {{ paymentId: string, orderId: string | null, status: string, amountPaise: number,
 *   currency: string }}
 */
export function mapPaymentEntity(entity) {
  return {
    paymentId: entity.id,
    orderId: entity.order_id ?? null,
    status: entity.status,
    amountPaise: entity.amount,
    currency: entity.currency,
  };
}

/**
 * Reads one payment from Razorpay (authoritative status and amount).
 * @param {string} paymentId Razorpay payment id (pay_…).
 * @returns {Promise<{ paymentId: string, orderId: string | null, status: string,
 *   amountPaise: number, currency: string }>} status: created | authorized | captured |
 *   refunded | failed (Razorpay payment states).
 * @throws {GatewayError}
 */
export async function fetchPayment(paymentId) {
  const razorpay = getClient();
  try {
    return mapPaymentEntity(requireEntity(await withDeadline(razorpay.payments.fetch(paymentId))));
  } catch (error) {
    throw toGatewayError(error);
  }
}

/**
 * Finds the order created with this receipt (our payment id), when its creation had no clear
 * answer (S8-06). undefined = Razorpay has no such order.
 * @param {string} receipt
 * @returns {Promise<{ orderId: string } | undefined>}
 * @throws {GatewayError}
 */
export async function findOrderByReceipt(receipt) {
  const razorpay = getClient();
  try {
    const { items } = await withDeadline(razorpay.orders.all({ receipt }));
    const order = items.find((item) => item.receipt === receipt);
    return order && { orderId: order.id };
  } catch (error) {
    throw toGatewayError(error);
  }
}

/**
 * Every payment attempt made on an order (S8-06), mapped as in fetchPayment.
 * @param {string} orderId Razorpay order id (order_…).
 * @returns {Promise<Array<ReturnType<typeof mapPaymentEntity>>>}
 * @throws {GatewayError}
 */
export async function fetchOrderPayments(orderId) {
  const razorpay = getClient();
  try {
    const { items } = await withDeadline(razorpay.orders.fetchPayments(orderId));
    return items.map(mapPaymentEntity);
  } catch (error) {
    throw toGatewayError(error);
  }
}

/**
 * Maps a Razorpay refund entity to the fields we use.
 * @returns {{ refundId: string, paymentId: string, receipt: string | null, status: string,
 *   amountPaise: number, currency: string }} status: pending | processed | failed
 */
export function mapRefundEntity(entity) {
  return {
    refundId: entity.id,
    paymentId: entity.payment_id,
    receipt: entity.receipt ?? null,
    status: entity.status,
    amountPaise: entity.amount,
    currency: entity.currency,
  };
}

/**
 * Refunds a captured payment at normal speed (S9-03). Razorpay treats `receipt` as an
 * idempotency key: a second refund of the payment with the same receipt is REFUSED (docs checked
 * 2026-12-29). A refusal carries Razorpay's text as `reason` (e.g. balance too low), because all
 * of them share one code.
 * @param {{ gatewayPaymentId: string, amountPaise: number, receipt: string,
 *   notes: Record<string, string> }} refund notes: ids only.
 * @returns {Promise<ReturnType<typeof mapRefundEntity>>}
 * @throws {GatewayError}
 */
export async function createRefund({ gatewayPaymentId, amountPaise, receipt, notes }) {
  const razorpay = getClient();
  try {
    return mapRefundEntity(
      requireEntity(
        await withDeadline(
          razorpay.payments.refund(gatewayPaymentId, {
            amount: amountPaise,
            speed: 'normal',
            receipt,
            notes,
          }),
        ),
      ),
    );
  } catch (error) {
    const mapped = toGatewayError(error);
    if (mapped.kind === GatewayErrorKind.REFUSED && error?.error?.description) {
      mapped.reason = String(error.error.description).slice(0, 200);
    }
    throw mapped;
  }
}

/**
 * Every refund of a payment, whoever made it (S9-03, S9-04). Razorpay returns 10 by default and
 * 100 at most.
 * @param {string} gatewayPaymentId
 * @returns {Promise<Array<ReturnType<typeof mapRefundEntity>>>}
 * @throws {GatewayError}
 */
export async function fetchPaymentRefunds(gatewayPaymentId) {
  const razorpay = getClient();
  try {
    const { items } = await withDeadline(
      razorpay.payments.fetchMultipleRefund(gatewayPaymentId, { count: 100 }),
    );
    return items.map((item) => mapRefundEntity(requireEntity(item)));
  } catch (error) {
    throw toGatewayError(error);
  }
}
