import { Navigate, Outlet, useSearchParams } from 'react-router';
import { Loading } from '@/components/common/QueryState';
import { useAuth } from '../hooks/useAuth';
import { safeRedirect } from '../formErrors';

/** Layout route for /login and /register: a signed-in user is sent on to their target. */
export function GuestOnly() {
  const { status } = useAuth();
  const [searchParams] = useSearchParams();

  if (status === 'loading') {
    return (
      <div className="flex justify-center py-16">
        <Loading />
      </div>
    );
  }
  if (status === 'authenticated') {
    return <Navigate to={safeRedirect(searchParams.get('redirect'))} replace />;
  }
  return <Outlet />;
}
