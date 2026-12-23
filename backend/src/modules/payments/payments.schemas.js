import { z } from 'zod';

/** POST /payments/orders body: the caller's reservation to pay for. Amounts are never sent. */
export const createPaymentOrderBodySchema = z.object({ reservationId: z.uuid() });
