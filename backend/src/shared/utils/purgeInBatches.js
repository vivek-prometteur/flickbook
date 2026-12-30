// Cleanup of disposable rows (S12-08; spec §10.3, 12.6.14). Only for data nobody needs once it is
// old: never bookings, payments, refunds, shows or audit logs (CLAUDE.md §4.10).

// Small batches keep each delete short, so it holds few locks and never nears the statement
// timeout. What a run leaves behind, the next one takes.
const BATCH_SIZE = 1000;
const MAX_BATCHES = 50;

/**
 * Calls `deleteBatch(limit)` until it finds less than a full batch, at most MAX_BATCHES times.
 * Each call must be one statement of its own that skips locked rows, so several workers can run
 * this at once.
 * @param {(limit: number) => Promise<number>} deleteBatch returns how many rows it deleted
 * @returns {Promise<{ deleted: number, batches: number }>}
 */
export async function purgeInBatches(deleteBatch) {
  const totals = { deleted: 0, batches: 0 };
  while (totals.batches < MAX_BATCHES) {
    const deleted = await deleteBatch(BATCH_SIZE);
    totals.batches += 1;
    totals.deleted += deleted;
    if (deleted < BATCH_SIZE) break;
  }
  return totals;
}
