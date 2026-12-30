import { TriangleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';
import { formatCountdown } from '../hooks/useCountdown';

const LAST_MINUTE_MS = 60000;

/** The time left; in the last minute with an icon and words as well as a colour. */
export function Countdown({ msLeft }) {
  const lastMinute = msLeft <= LAST_MINUTE_MS;
  return (
    <p className={cn('flex shrink-0 items-center gap-1.5 text-sm', lastMinute && 'text-warning')}>
      {lastMinute && <TriangleAlert aria-hidden="true" className="size-4 shrink-0" />}
      <span className={lastMinute ? 'font-semibold' : 'text-muted-foreground'}>
        {lastMinute ? 'Last minute' : 'Time left'}
      </span>
      <span className="text-base font-semibold tabular-nums">{formatCountdown(msLeft)}</span>
    </p>
  );
}
