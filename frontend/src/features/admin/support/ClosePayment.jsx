import { ReasonForm } from './ReasonForm';
import { closePayment } from './supportApi';

/** Offered only for a payment that needs reconciliation (S11-06). */
export function ClosePayment({ payment }) {
  if (payment.status !== 'REQUIRES_RECONCILIATION') return null;
  return (
    <ReasonForm
      label="Close payment"
      submitLabel="Close this payment"
      explanation="First settle it on the Razorpay Dashboard, for example by refunding a wrong amount there. Closing sends no money and creates no booking."
      onSubmit={({ reason }) => closePayment({ paymentId: payment.id, reason })}
    />
  );
}
