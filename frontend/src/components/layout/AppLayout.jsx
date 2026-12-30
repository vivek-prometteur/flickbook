import { Link, Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';
import { useRouteTheme } from '@/lib/theme';

function AuthNav() {
  const { status, user, logout } = useAuth();
  const navigate = useNavigate();

  if (status === 'loading') return null;

  if (status === 'anonymous') {
    return (
      <nav aria-label="Main" className="flex flex-wrap items-center justify-end gap-1">
        <Button asChild variant="ghost" size="sm">
          <Link to="/login">Sign in</Link>
        </Button>
        <Button asChild size="sm">
          <Link to="/register">Create account</Link>
        </Button>
      </nav>
    );
  }

  // Leave the page first, so a protected page does not bounce to /login?redirect=… on sign-out.
  const onLogout = () => {
    navigate('/', { replace: true });
    logout();
  };

  return (
    <nav aria-label="Main" className="flex min-w-0 flex-wrap items-center justify-end gap-1">
      {user.role === Roles.ADMIN && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/admin">Admin</Link>
        </Button>
      )}
      {user.role === Roles.THEATRE_STAFF && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/scan">Scan tickets</Link>
        </Button>
      )}
      {user.role === Roles.CUSTOMER && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/bookings">My bookings</Link>
        </Button>
      )}
      <Button asChild variant="ghost" size="sm">
        <Link to="/account" aria-label={`My account (${user.fullName})`}>
          <span className="max-w-32 truncate">{user.fullName}</span>
        </Link>
      </Button>
      <Button variant="outline" size="sm" onClick={onLogout}>
        Sign out
      </Button>
    </nav>
  );
}

export function AppLayout() {
  useRouteTheme();
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-background focus:p-3 focus:underline"
      >
        Skip to content
      </a>
      <header className="border-b">
        <div className="mx-auto flex min-h-14 max-w-6xl flex-wrap items-center justify-between gap-x-4 px-4 py-2">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            FlickBook
          </Link>
          <AuthNav />
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 outline-none"
      >
        <Outlet />
      </main>
      <footer className="border-t py-4 text-center text-sm text-muted-foreground">
        © FlickBook
      </footer>
    </div>
  );
}
