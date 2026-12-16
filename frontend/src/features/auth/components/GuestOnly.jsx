import { Navigate, Outlet, useSearchParams } from 'react-router';
import { useAuth } from '../hooks/useAuth';
import { safeRedirect } from '../formErrors';

/** Layout route for /login and /register: a signed-in user is sent on to their target. */
export function GuestOnly() {
  const { status } = useAuth();
  const [searchParams] = useSearchParams();

  if (status === 'loading') {
    return (
      <p role="status" className="py-16 text-center text-muted-foreground">
        Loading…
      </p>
    );
  }
  if (status === 'authenticated') {
    return <Navigate to={safeRedirect(searchParams.get('redirect'))} replace />;
  }
  return <Outlet />;
}
