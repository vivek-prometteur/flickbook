import { CircleCheck, CircleX, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';

const TONES = {
  good: { Icon: CircleCheck, classes: 'border-success/40 bg-success/5 text-success' },
  waiting: { Icon: Clock, classes: 'border-warning/40 bg-warning/5 text-warning' },
  bad: { Icon: CircleX, classes: 'border-destructive/40 bg-destructive/5 text-destructive' },
  neutral: { classes: 'border-border bg-muted text-foreground' },
};

/**
 * A short state in words; colour and icon only repeat it. The icon also keeps "waiting" apart
 * from the gold of the dark theme.
 * @param {{ tone?: keyof TONES, children: import('react').ReactNode }} props
 */
export function StatusBadge({ tone = 'neutral', children }) {
  const { Icon, classes } = TONES[tone];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold whitespace-nowrap tabular-nums',
        classes,
      )}
    >
      {Icon && <Icon aria-hidden="true" className="size-3.5 shrink-0" />}
      {/* One element, so that flex keeps the spaces inside the text. */}
      <span>{children}</span>
    </span>
  );
}
