import { CircleUser, LogOut } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';
import { usePageChange } from '@/lib/usePageChange';
import { useRouteTheme } from '@/lib/theme';
import { cn } from '@/lib/utils';

// The page a role comes for, next to its account.
const HOME_LINKS = {
  [Roles.ADMIN]: { to: '/admin', text: 'Admin' },
  [Roles.THEATRE_STAFF]: { to: '/scan', text: 'Scan tickets' },
  [Roles.CUSTOMER]: { to: '/bookings', text: 'My bookings' },
};

/** A header link; NavLink sets aria-current on the section the visitor is in. */
function HeaderLink(props) {
  return (
    <Button asChild variant="ghost" size="sm" className="aria-[current=page]:bg-accent">
      <NavLink {...props} />
    </Button>
  );
}

/** No gold button here: that is for the main action of the page below. */
function AuthNav() {
  const { status, user, logout } = useAuth();
  const navigate = useNavigate();

  if (status === 'loading') return null;

  if (status === 'anonymous') {
    return (
      <nav aria-label="Main" className="flex items-center gap-1">
        <HeaderLink to="/login">Sign in</HeaderLink>
        <Button asChild variant="outline" size="sm">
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

  const home = HOME_LINKS[user.role];
  // On a phone the account and sign-out are icons, so that everything fits in one row.
  return (
    <nav aria-label="Main" className="flex items-center gap-1">
      {home && <HeaderLink to={home.to}>{home.text}</HeaderLink>}
      <HeaderLink to="/account" aria-label={`My account, ${user.fullName}`}>
        <CircleUser aria-hidden="true" className="size-5 sm:size-4" />
        <span className="hidden max-w-32 truncate sm:block">{user.fullName}</span>
      </HeaderLink>
      <Button variant="ghost" size="sm" onClick={onLogout}>
        <LogOut aria-hidden="true" className="size-5 sm:size-4" />
        <span className="sr-only sm:not-sr-only">Sign out</span>
      </Button>
    </nav>
  );
}

export function AppLayout() {
  useRouteTheme();
  usePageChange();
  const { pathname } = useLocation();
  const width = /^\/admin(\/|$)/i.test(pathname) ? 'max-w-[90rem]' : 'max-w-6xl'; // room for tables
  return (
    <div className="flex min-h-screen flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-popover focus:px-4 focus:py-3 focus:text-popover-foreground focus:underline"
      >
        Skip to content
      </a>
      <header className="border-b bg-card">
        <div
          className={cn(
            'mx-auto flex min-h-16 items-center justify-between gap-2 px-4 md:px-6',
            width,
          )}
        >
          <Link to="/" className="rounded-sm py-2 text-lg font-bold tracking-tight">
            FlickBook
          </Link>
          <AuthNav />
        </div>
      </header>
      <main
        id="main"
        tabIndex={-1}
        className={cn('mx-auto w-full flex-1 px-4 py-8 outline-none md:px-6', width)}
      >
        <Outlet />
      </main>
      <footer className="border-t py-6 text-center text-sm text-muted-foreground">
        © FlickBook
      </footer>
    </div>
  );
}
