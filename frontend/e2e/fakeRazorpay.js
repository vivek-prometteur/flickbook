import { createHmac } from 'node:crypto';
import { createServer } from 'node:http';
import { GATEWAY_PORT, RAZORPAY_KEY_SECRET } from './settings.js';

/**
 * The few Razorpay API calls FlickBook makes, in memory. Every payment is captured at once and
 * every refund processed at once. `POST /test/pay` is not Razorpay's: it stands for a customer who
 * pays in Checkout, and answers what Checkout then hands to the page.
 */
export function startFakeRazorpay() {
  const orders = new Map();
  const payments = new Map();
  const refunds = [];
  let sequence = 0;
  const newId = (prefix) => `${prefix}_e2e${String((sequence += 1)).padStart(11, '0')}`;
  const list = (items) => ({ entity: 'collection', count: items.length, items });

  const routes = [
    [
      'POST /v1/orders',
      (_match, body) => {
        const { amount, currency, receipt } = body;
        const order = { id: newId('order'), amount, currency, receipt, status: 'created' };
        orders.set(order.id, order);
        return order;
      },
    ],
    [
      'GET /v1/orders',
      (_match, _body, query) =>
        list([...orders.values()].filter((order) => order.receipt === query.get('receipt'))),
    ],
    [
      'GET /v1/orders/([^/]+)/payments',
      ([, id]) => list([...payments.values()].filter((payment) => payment.order_id === id)),
    ],
    ['GET /v1/payments/([^/]+)', ([, id]) => payments.get(id)],
    [
      'POST /v1/payments/([^/]+)/refund',
      ([, id], body) => {
        const payment = payments.get(id);
        if (!payment) return undefined;
        const refund = {
          id: newId('rfnd'),
          payment_id: id,
          amount: Number(body.amount),
          currency: payment.currency,
          receipt: body.receipt,
          status: 'processed',
        };
        refunds.push(refund);
        return refund;
      },
    ],
    [
      'GET /v1/payments/([^/]+)/refunds',
      ([, id]) => list(refunds.filter((refund) => refund.payment_id === id)),
    ],
    [
      'POST /test/pay',
      (_match, { orderId }) => {
        const { amount, currency } = orders.get(orderId);
        const id = newId('pay');
        payments.set(id, { id, order_id: orderId, status: 'captured', amount, currency });
        return {
          razorpay_order_id: orderId,
          razorpay_payment_id: id,
          razorpay_signature: createHmac('sha256', RAZORPAY_KEY_SECRET)
            .update(`${orderId}|${id}`)
            .digest('hex'),
        };
      },
    ],
  ].map(([pattern, handler]) => [new RegExp(`^${pattern}$`), handler]);

  const server = createServer(async (request, response) => {
    let text = '';
    for await (const chunk of request) text += chunk;
    const url = new URL(request.url, 'http://localhost');
    let answer;
    for (const [pattern, handler] of routes) {
      const match = `${request.method} ${url.pathname}`.match(pattern);
      if (match) answer = handler(match, text ? JSON.parse(text) : {}, url.searchParams);
    }
    response.writeHead(answer ? 200 : 400, { 'content-type': 'application/json' });
    response.end(
      JSON.stringify(
        answer ?? { error: { code: 'BAD_REQUEST_ERROR', description: 'The id does not exist' } },
      ),
    );
  });
  server.listen(GATEWAY_PORT, '127.0.0.1');
}
