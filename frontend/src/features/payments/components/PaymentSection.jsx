import { CircleAlert, LoaderCircle } from 'lucide-react';
import { Notice } from '@/components/common/Notice';
import { Button } from '@/components/ui/button';
import { errorMessage } from '@/lib/formErrors';
import { CHECKOUT_LOAD_FAILED_TEXT, paymentMessages } from '../messages';

/**
 * Pay button for a live hold (S7-04), off from the click until Checkout is closed. What happens
 * after paying is on the payment page (S8-09). Goes with PaymentNotice.
 * @param {{ payment: ReturnType<typeof import('../hooks/usePayment').usePayment>,
 *   label?: string, className?: string }} props
 */
export function PayButton({ payment, label = 'Pay now', className }) {
  return (
    <Button onClick={payment.pay} disabled={payment.busy} className={className}>
      {payment.phase === 'starting' && (
        <LoaderCircle aria-hidden="true" className="motion-safe:animate-spin" />
      )}
      {payment.phase === 'starting' && 'Opening payment…'}
      {payment.phase === 'checkout' && 'Payment window open'}
      {payment.phase === 'idle' && label}
    </Button>
  );
}

/**
 * Why the last attempt did not lead to a payment, and what to do next; nothing otherwise.
 * @param {{ payment: ReturnType<typeof import('../hooks/usePayment').usePayment> }} props
 */
export function PaymentNotice({ payment }) {
  if (payment.dismissed) {
    return (
      <Notice role="status" Icon={CircleAlert} className="text-sm">
        Payment not completed. Your seats are still held: you can pay until the timer ends.
      </Notice>
    );
  }
  if (!payment.checkoutLoadFailed && !payment.error) return null;
  return (
    <Notice role="alert" Icon={CircleAlert} className="text-sm text-destructive">
      {payment.checkoutLoadFailed
        ? CHECKOUT_LOAD_FAILED_TEXT
        : errorMessage(payment.error, paymentMessages)}
    </Notice>
  );
}
