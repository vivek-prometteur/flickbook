import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { hasSessionCookie, onSessionEnd, refreshSession, setAccessToken } from '@/lib/axios';
import * as authApi from '../api/authApi';
import { AuthContext } from './AuthContext';

const ANONYMOUS = { status: 'anonymous', user: null };

/**
 * Holds the signed-in user (transient session state, so Context rather than React Query).
 * On page load the access token is gone (memory only), so the session is restored with one
 * refresh call, skipped when there are no session cookies at all.
 */
export function AuthProvider({ children }) {
  const queryClient = useQueryClient();
  const [state, setState] = useState(() =>
    hasSessionCookie() ? { status: 'loading', user: null } : ANONYMOUS,
  );

  // Restore the session once. Single-flight refresh makes StrictMode's double effect harmless.
  const restoring = state.status === 'loading';
  useEffect(() => {
    if (!restoring) return;
    let active = true;
    refreshSession()
      .then(({ user }) => active && setState({ status: 'authenticated', user }))
      .catch(() => active && setState(ANONYMOUS));
    return () => {
      active = false;
    };
  }, [restoring]);

  // Refresh rejected (expired, revoked or reused family): drop the user and any cached data.
  useEffect(
    () =>
      onSessionEnd(() => {
        setState(ANONYMOUS);
        queryClient.clear();
      }),
    [queryClient],
  );

  const login = useCallback(async (values) => {
    const session = await authApi.login(values);
    setAccessToken(session.accessToken);
    setState({ status: 'authenticated', user: session.user });
    return session.user;
  }, []);

  // The API does not sign in on register, so sign in straight after with the same values.
  const register = useCallback(
    async (values) => {
      await authApi.register(values);
      return login({ email: values.email, password: values.password });
    },
    [login],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Still sign out locally; the cookie expires on its own if the call never arrived.
    }
    setAccessToken(null);
    setState(ANONYMOUS);
    queryClient.clear();
  }, [queryClient]);

  /** Throws when it was refused, e.g. a wrong password: the user then stays signed in. */
  const deleteAccount = useCallback(
    async (password) => {
      await authApi.deleteAccount(password);
      setAccessToken(null);
      setState(ANONYMOUS);
      queryClient.clear();
    },
    [queryClient],
  );

  const value = useMemo(
    () => ({ ...state, login, register, logout, deleteAccount }),
    [state, login, register, logout, deleteAccount],
  );

  return <AuthContext value={value}>{children}</AuthContext>;
}
