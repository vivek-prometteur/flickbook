import { z } from 'zod';

// Lowercased and trimmed before validation, matching CHECK users_email_normalized_chk.
const email = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const registerBodySchema = z.object({
  email,
  // 8 minimum (NIST SP 800-63B). 128 maximum stops very long inputs from tying up hashing.
  // Not trimmed: spaces are valid password characters.
  password: z.string().min(8).max(128),
  fullName: z.string().trim().min(1).max(100),
});

/** Deleting the account asks for the password again. */
export const deleteAccountBodySchema = z.object({ password: z.string().min(1).max(128) });

export const loginBodySchema = z.object({
  email,
  // No length rules on login beyond a sane cap: a policy change must not lock out old users.
  password: z.string().min(1).max(128),
});
