/** What to do with a requested status change (decideTransition). */
export const TransitionDecision = Object.freeze({
  APPLY: 'APPLY', // allowed: write the new status
  NOOP: 'NOOP', // already in that status (duplicate delivery): write nothing
  IGNORE: 'IGNORE', // stale or backwards (out-of-order event): record it, change nothing
});

/**
 * Looks up a status change in a module's transition table. Duplicate and out-of-order gateway
 * events are normal, so they never throw; an unknown status is a programming error and does.
 * @param {Readonly<Record<string, readonly string[]>>} transitions allowed next statuses, by status
 * @param {string} entity name for the error message, e.g. 'payment'
 * @param {string} from current status, on a row the caller has locked
 * @param {string} to requested status
 * @returns {'APPLY' | 'NOOP' | 'IGNORE'}
 */
export function decideTransition(transitions, entity, from, to) {
  for (const status of [from, to]) {
    if (!Object.hasOwn(transitions, status)) throw new Error(`Unknown ${entity} status: ${status}`);
  }
  if (from === to) return TransitionDecision.NOOP;
  return transitions[from].includes(to) ? TransitionDecision.APPLY : TransitionDecision.IGNORE;
}
