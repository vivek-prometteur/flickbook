import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { formatPaise } from '@/features/shows/format';
import { CHECKOUT_LOAD_FAILED_TEXT, paymentMessages, paymentStatusText } from '../messages';

/**
 * Pay button and payment progress for a hold (S7-04). Shows only what the server says about the
 * payment; Checkout's own success message is never taken as the result.
 * Minimal UI until the full redesign.
 * @param {{ payment: ReturnType<typeof import('../hooks/usePayment').usePayment>,
 *   canPay: boolean }} props canPay: the hold is still live, so a new attempt may start.
 */
export function PaymentSection({ payment, canPay }) {
  const { phase, payment: current } = payment;

  if (phase === 'confirming') {
    const status = current?.status ?? 'PENDING';
    return (
      <div className="space-y-2 rounded border p-3" aria-live="polite">
        <p role="status" className="font-medium">
          {paymentStatusText[status]}
        </p>
        {current && (
          <p className="text-sm text-muted-foreground">
            {formatPaise(current.subtotalPaise)} + {formatPaise(current.feePaise)} fee ={' '}
            {formatPaise(current.amountPaise)}
          </p>
        )}
        {payment.pollStopped && (
          <>
            <p className="text-sm">
              Still waiting for the bank. A payment that went through is never lost: it will be
              confirmed or refunded.
            </p>
            <Button variant="outline" onClick={payment.checkAgain}>
              Check again
            </Button>
          </>
        )}
        {payment.settled && status !== 'SUCCEEDED' && canPay && (
          <Button onClick={payment.pay}>Try paying again</Button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <Button onClick={payment.pay} disabled={!canPay || payment.busy}>
        {phase === 'starting'
          ? 'Opening payment…'
          : phase === 'checkout'
            ? 'Payment window open'
            : 'Pay now'}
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
