// Payment state machine (S7-02, S7-08; spec §11.4, 12.4.15). The allowed edges are written out
// here on purpose, so changing the table in payment.model.js needs a deliberate change here too.
import { describe, expect, it } from 'vitest';
import {
  PaymentStatus,
  checkPaymentTransition,
  decidePaymentTransition,
  isFinalPaymentStatus,
} from '../../src/modules/payments/payment.model.js';

const allowed = {
  CREATED: ['PENDING', 'FAILED', 'CANCELLED', 'REQUIRES_RECONCILIATION'],
  PENDING: ['SUCCEEDED', 'FAILED', 'CANCELLED', 'REQUIRES_RECONCILIATION'],
  FAILED: ['SUCCEEDED', 'REQUIRES_RECONCILIATION'],
  CANCELLED: ['SUCCEEDED', 'REQUIRES_RECONCILIATION'],
  REQUIRES_RECONCILIATION: ['SUCCEEDED', 'FAILED', 'CANCELLED'],
  SUCCEEDED: [],
};
const statuses = Object.values(PaymentStatus);

describe('payment state machine', () => {
  it('covers every status', () => {
    expect(Object.keys(allowed).sort()).toEqual([...statuses].sort());
  });

  it.each(statuses.flatMap((from) => statuses.map((to) => [from, to])))('%s → %s', (from, to) => {
    if (from === to) {
      expect(decidePaymentTransition(from, to)).toBe('NOOP');
      expect(checkPaymentTransition(from, to)).toBe(false);
    } else if (allowed[from].includes(to)) {
      expect(decidePaymentTransition(from, to)).toBe('APPLY');
      expect(checkPaymentTransition(from, to)).toBe(true);
    } else {
      expect(decidePaymentTransition(from, to)).toBe('IGNORE');
      expect(() => checkPaymentTransition(from, to)).toThrow(
        expect.objectContaining({ code: 'PAYMENT_STATE_CONFLICT', status: 409 }),
      );
    }
  });

  it('only SUCCEEDED is final; an unknown status is a programming error', () => {
    expect(statuses.filter(isFinalPaymentStatus)).toEqual(['SUCCEEDED']);
    expect(() => decidePaymentTransition('PENDING', 'PAID')).toThrow('Unknown payment status');
  });
});
