import { formatInstant } from '@/features/shows/format';

const stepText = {
  REQUESTED: 'Refund requested',
  PROCESSING: 'Sent to the payment provider',
  DELAYED: 'Delayed; we are working on it',
  COMPLETED: 'Refunded. Your bank may take a few days to show it.',
};

/** What happened to a refund so far (S9-06), in the viewer's own time. Minimal UI for now. */
export function RefundTimeline({ timeline }) {
  return (
    <ol aria-label="Refund progress" className="space-y-1 text-sm">
      {timeline.map(({ step, at }) => (
        <li key={step}>
          {stepText[step]} <span className="text-muted-foreground">· {formatInstant(at)}</span>
        </li>
      ))}
    </ol>
  );
}
