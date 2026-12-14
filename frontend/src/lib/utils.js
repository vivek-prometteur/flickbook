import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/** Joins class names and resolves conflicting Tailwind classes (shadcn/ui convention). */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
