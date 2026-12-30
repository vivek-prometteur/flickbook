import { PageTitle } from '@/components/common/PageTitle';
import { Check, Circle, Clock, LoaderCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { pendingText } from '../messages';

function Spinner() {
  return (
    <LoaderCircle
      aria-hidden="true"
      className="size-5 shrink-0 animate-spin motion-reduce:animate-none"
    />
  );
}

const STEP_STATES = {
  done: { icon: <Check aria-hidden="true" className="size-5 shrink-0" />, spoken: 'done' },
  current: { icon: <Spinner />, spoken: 'in progress' },
  next: {
    icon: <Circle aria-hidden="true" className="size-5 shrink-0 opacity-60" />,
    spoken: 'not started',
  },
};

function Step({ state, children }) {
  const { icon, spoken } = STEP_STATES[state];
  return (
    <li
      className={cn(
        'flex items-center gap-3',
        state === 'current' ? 'font-medium' : 'text-muted-foreground',
      )}
    >
      {icon}
      <span>
        {children}
        <span className="sr-only">: {spoken}</span>
      </span>
    </li>
  );
}

/**
 * A payment that is neither booked, refunded nor failed yet (UI-3-03). In neutral colours only,
 * so that it never looks like success or failure. The steps are what the server says, not a guess:
 * the payment first, then the seats. Read out by the page's status region around it.
 * @param {{ status: string, stopped: boolean }} props status: of the payment; stopped: the page no
 *   longer asks the server by itself.
 */
export function PendingPayment({ status, stopped }) {
  const checking = status === 'REQUIRES_RECONCILIATION';
  const paid = status === 'SUCCEEDED';
  return (
    <div className="max-w-xl space-y-4 rounded-lg border bg-card p-5">
      <PageTitle>{stopped ? 'Payment takes longer than usual' : 'Checking your payment'}</PageTitle>
      <h1 className="type-page flex items-start gap-3">
        {stopped && <Clock aria-hidden="true" className="mt-1 size-6 shrink-0" />}
        {stopped
          ? 'This is taking longer than usual'
          : checking
            ? 'Checking your payment…'
            : 'Confirming your booking…'}
      </h1>
      <p>
        {pendingText[status] ?? pendingText.PENDING}
        {!stopped && !checking && ' This usually takes a few seconds.'}
      </p>
      {!stopped && !checking && (
        <ol className="space-y-2">
          <Step state={paid ? 'done' : 'current'}>Confirming the payment with the bank</Step>
          <Step state={paid ? 'current' : 'next'}>Booking your seats</Step>
        </ol>
      )}
      {(stopped || checking) && (
        <p>
          Please do not pay again. You can leave this page: a payment that went through is never
          lost. It is either booked, and then listed under My bookings, or refunded.
        </p>
      )}
    </div>
  );
}
