import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { CHECKOUT_LOAD_FAILED_TEXT, paymentMessages } from '../messages';

/**
 * Pay button for a hold (S7-04). What happens after paying is on the payment page (S8-09).
 * Minimal UI until the full redesign.
 * @param {{ payment: ReturnType<typeof import('../hooks/usePayment').usePayment>,
 *   canPay: boolean, label?: string }} props canPay: the hold is still live, so a new attempt may
 *   start.
 */
export function PaymentSection({ payment, canPay, label = 'Pay now' }) {
  const { phase } = payment;
  return (
    <div className="space-y-2">
      <Button onClick={payment.pay} disabled={!canPay || payment.busy}>
        {phase === 'starting'
          ? 'Opening payment…'
          : phase === 'checkout'
            ? 'Payment window open'
            : label}
      </Button>
      <p className="text-xs text-muted-foreground">
        A convenience fee per ticket is added at payment.
      </p>
      {payment.dismissed && (
        <p className="text-sm">
          Payment not completed. Your seats are still held until the timer ends.
        </p>
      )}
      {payment.checkoutLoadFailed && (
        <p role="alert" className="text-sm text-destructive">
          {CHECKOUT_LOAD_FAILED_TEXT}
        </p>
      )}
      {payment.error && (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(payment.error, paymentMessages)}
        </p>
      )}
    </div>
  );
}
