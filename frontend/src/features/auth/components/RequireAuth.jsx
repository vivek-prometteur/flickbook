import { Navigate, Outlet, useLocation } from 'react-router';
import { useAuth } from '../hooks/useAuth';
import { ForbiddenPage } from './ForbiddenPage';

/**
 * Layout route guard. Signed-out users go to /login and come back afterwards; signed-in users
 * without one of `roles` (when given) see a 403 page.
 * This only shapes the UI: the API enforces every permission on its own (authorize()).
 * @param {{ roles?: string[] }} props
 */
export function RequireAuth({ roles }) {
  const { status, user } = useAuth();
  const location = useLocation();

  if (status === 'loading') {
    return (
      <p role="status" className="py-16 text-center text-muted-foreground">
        Loading…
      </p>
    );
  }

  if (status === 'anonymous') {
    const redirect = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirect)}`} replace />;
  }

  if (roles && !roles.includes(user.role)) return <ForbiddenPage />;

  return <Outlet />;
}
