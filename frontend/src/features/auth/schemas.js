import { z } from 'zod';

// Mirror backend/src/modules/auth/auth.schemas.js. The server re-validates; these only give
// fast feedback.
const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email('Enter a valid email address').max(254, 'Email is too long'));

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Enter your password').max(128, 'Password is too long'),
});

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Enter your name').max(100, 'Name is too long'),
    email,
    // Not trimmed: spaces are valid password characters.
    password: z.string().min(8, 'Use at least 8 characters').max(128, 'Use at most 128 characters'),
    confirmPassword: z.string(),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
