import { Check, Circle, CircleCheck, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatInstant } from '@/features/shows/format';

const stepText = {
  REQUESTED: 'Refund requested',
  PROCESSING: 'Sent to the payment provider',
  DELAYED: 'Delayed; we are working on it. You do not need to do anything.',
  COMPLETED: 'Refunded. Your bank may take a few days to show it.',
};

/** What is still to come after the last step, in order. A delay is never announced ahead. */
const nextText = { PROCESSING: 'Sent to the payment provider', COMPLETED: 'Money returned to you' };

const currentIcon = {
  DELAYED: [Clock, 'text-warning'],
  COMPLETED: [CircleCheck, 'text-success'],
};

function Step({ Icon, iconClass, children, ...props }) {
  return (
    <li className="flex items-start gap-3" {...props}>
      <Icon aria-hidden="true" className={cn('size-5 shrink-0', iconClass)} />
      <span>{children}</span>
    </li>
  );
}

/**
 * How far a refund is (S9-06, UI-5-05): the steps so far with their time (the viewer's own), the
 * last of them standing out as the current one, then what is still to come.
 * @param {{ timeline: { step: string, at: string }[] }} props oldest first, each step once
 */
export function RefundTimeline({ timeline }) {
  const reached = timeline.map(({ step }) => step);
  const ahead = Object.keys(nextText).filter(
    (step) => !reached.includes(step) && !reached.includes('COMPLETED'),
  );
  return (
    <ol aria-label="Refund progress" className="space-y-3 pt-1 text-sm">
      {timeline.map(({ step, at }, index) => {
        const current = index === timeline.length - 1;
        const [Icon, iconClass] = current
          ? (currentIcon[step] ?? [Clock, 'text-foreground'])
          : [Check, 'text-muted-foreground'];
        return (
          <Step
            key={step}
            Icon={Icon}
            iconClass={iconClass}
            aria-current={current ? 'step' : undefined}
          >
            <span className={current ? 'font-semibold' : 'text-muted-foreground'}>
              {stepText[step]}
            </span>{' '}
            <span className="block text-muted-foreground">{formatInstant(at)}</span>
          </Step>
        );
      })}
      {ahead.map((step) => (
        <Step key={step} Icon={Circle} iconClass="text-muted-foreground opacity-60">
          <span className="sr-only">Still to come: </span>
          <span className="text-muted-foreground">{nextText[step]}</span>
        </Step>
      ))}
    </ol>
  );
}
