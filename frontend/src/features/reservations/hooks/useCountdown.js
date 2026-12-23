import { useEffect, useState } from 'react';
import { serverNow } from '@/lib/serverClock';

function remainingMs(expiresAt) {
  return expiresAt ? Math.max(0, Date.parse(expiresAt) - serverNow()) : 0;
}

/**
 * Milliseconds left until `expiresAt` (server time, ISO), on the corrected server clock, so a
 * wrong device clock does not change it. Ticks every second and stops at 0.
 * @param {string | null | undefined} expiresAt
 */
export function useCountdown(expiresAt) {
  const [state, setState] = useState(() => ({ expiresAt, left: remainingMs(expiresAt) }));

  // A new expiresAt is measured in the same render, never shown as the old value (or 0) first.
  let current = state;
  if (state.expiresAt !== expiresAt) {
    current = { expiresAt, left: remainingMs(expiresAt) };
    setState(current);
  }

  useEffect(() => {
    if (!expiresAt) return undefined;
    const timer = setInterval(() => {
      const left = remainingMs(expiresAt);
      setState({ expiresAt, left });
      if (left === 0) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [expiresAt]);

  return current.left;
}

/** 125000 → '2:05'. */
export function formatCountdown(ms) {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
