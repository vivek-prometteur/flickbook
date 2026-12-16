import { createContext } from 'react';

/**
 * status: 'loading' (restoring the session on page load) | 'authenticated' | 'anonymous'.
 * @type {import('react').Context<null | {
 *   status: 'loading' | 'authenticated' | 'anonymous',
 *   user: null | { id: string, email: string, fullName: string, role: string, createdAt: string },
 *   login: (values: { email: string, password: string }) => Promise<object>,
 *   register: (values: { email: string, password: string, fullName: string }) => Promise<object>,
 *   logout: () => Promise<void>,
 * }>}
 */
export const AuthContext = createContext(null);
