import { Link, Outlet, useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { Roles } from '@/features/auth/roles';

function AuthNav() {
  const { status, user, logout } = useAuth();
  const navigate = useNavigate();

  if (status === 'loading') return null;

  if (status === 'anonymous') {
    return (
      <nav className="flex items-center gap-2">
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
    <nav className="flex items-center gap-2">
      {user.role === Roles.ADMIN && (
        <Button asChild variant="ghost" size="sm">
          <Link to="/admin">Admin</Link>
        </Button>
      )}
      <Button asChild variant="ghost" size="sm">
        <Link to="/account">{user.fullName}</Link>
      </Button>
      <Button variant="outline" size="sm" onClick={onLogout}>
        Sign out
      </Button>
    </nav>
  );
}

export function AppLayout() {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link to="/" className="text-lg font-semibold tracking-tight">
            FlickBook
          </Link>
          <AuthNav />
        </div>
      </header>
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8">
        <Outlet />
      </main>
      <footer className="border-t py-4 text-center text-sm text-muted-foreground">
        © FlickBook
      </footer>
    </div>
  );
}
