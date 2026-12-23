import { z } from 'zod';

/** POST /payments/orders body: the caller's reservation to pay for. Amounts are never sent. */
export const createPaymentOrderBodySchema = z.object({ reservationId: z.uuid() });

/** GET /payments/:paymentId path. */
export const paymentIdParamsSchema = z.object({ paymentId: z.uuid() });
