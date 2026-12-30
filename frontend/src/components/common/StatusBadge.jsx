import { cn } from '@/lib/utils';

const TONES = {
  good: 'border-green-700 bg-green-50 text-green-900',
  waiting: 'border-amber-700 bg-amber-50 text-amber-900',
  bad: 'border-red-700 bg-red-50 text-red-900',
  neutral: 'border-gray-500 bg-gray-50 text-gray-900',
};

/** A short state in words; the colour only repeats it. @param {{ tone?: keyof TONES }} props */
export function StatusBadge({ tone = 'neutral', children }) {
  return (
    <span
      className={cn('inline-block rounded border px-2 py-0.5 text-xs font-medium', TONES[tone])}
    >
      {children}
    </span>
  );
}
