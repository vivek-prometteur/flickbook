import { randomBytes } from 'node:crypto';
import argon2 from 'argon2';

// Argon2id with the OWASP Password Storage Cheat Sheet baseline (19 MiB, 2 passes, 1 lane).
// The parameters are stored inside each hash, so raising them later only affects new hashes.
const ARGON2_OPTIONS = Object.freeze({
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
});

/** @param {string} password */
export function hashPassword(password) {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/**
 * @param {string} hash
 * @param {string} password
 */
export function verifyPassword(hash, password) {
  return argon2.verify(hash, password);
}

// Hash of a random value nobody knows. Login verifies against it when the email does not
// exist, so "no such user" takes as long as "wrong password" and timing does not reveal
// which emails are registered.
let dummyHash;
export async function verifyAgainstDummy(password) {
  dummyHash ??= hashPassword(randomBytes(32).toString('hex'));
  await argon2.verify(await dummyHash, password);
  return false;
}
