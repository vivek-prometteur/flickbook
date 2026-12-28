import { randomInt } from 'node:crypto';

// Crockford base32: no I, L, O, U, so a reference read aloud or retyped is not misread.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `<prefix>-` + 8 random Crockford base32 characters (D18), e.g. FB-7K2M9QXA. */
export function newReferenceCode(prefix) {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CROCKFORD[randomInt(CROCKFORD.length)];
  return `${prefix}-${code}`;
}

const REFERENCE_ATTEMPTS = 3;

/**
 * Inserts a row with a fresh random reference, drawing a new one if it is already taken. `insert`
 * must use ON CONFLICT (reference) DO NOTHING and return undefined on a collision: a unique
 * violation would abort the surrounding PostgreSQL transaction and no retry inside it could work.
 * 32^8 values make even one collision very unlikely; three in a row means something is wrong, so
 * it throws and the caller's transaction rolls back.
 * @template T
 * @param {string} prefix
 * @param {(reference: string) => Promise<T | undefined>} insert
 * @returns {Promise<T>}
 */
export async function insertWithFreshReference(prefix, insert) {
  for (let i = 0; i < REFERENCE_ATTEMPTS; i += 1) {
    const row = await insert(newReferenceCode(prefix));
    if (row) return row;
  }
  throw new Error(`No free ${prefix} reference after ${REFERENCE_ATTEMPTS} attempts`);
}
