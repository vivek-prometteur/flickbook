import { randomInt } from 'node:crypto';

// Crockford base32: no I, L, O, U, so a reference read aloud or retyped is not misread.
const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** `<prefix>-` + 8 random Crockford base32 characters (D18), e.g. FB-7K2M9QXA. */
export function newReferenceCode(prefix) {
  let code = '';
  for (let i = 0; i < 8; i += 1) code += CROCKFORD[randomInt(CROCKFORD.length)];
  return `${prefix}-${code}`;
}
