import { Navigate, Outlet, useLocation } from 'react-router';
import { Loading } from '@/components/common/QueryState';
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
      <div className="flex justify-center py-16">
        <Loading />
      </div>
    );
  }

  if (status === 'anonymous') {
    const redirect = `${location.pathname}${location.search}${location.hash}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirect)}`} replace />;
  }

  if (roles && !roles.includes(user.role)) return <ForbiddenPage />;

  return <Outlet />;
}
