import { Link } from 'react-router';
import { DeleteAccount } from '../components/DeleteAccount';
import { useAuth } from '../hooks/useAuth';
import { Roles } from '../roles';

// Signed-in only.
export function AccountPage() {
  const { user } = useAuth();
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">My account</h1>
      <dl className="grid max-w-md grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Name</dt>
        <dd>{user.fullName}</dd>
        <dt className="text-muted-foreground">Email</dt>
        <dd>{user.email}</dd>
      </dl>
      {user.role === Roles.CUSTOMER && (
        <>
          <p>
            <Link to="/bookings" className="underline">
              My bookings
            </Link>
          </p>
          <DeleteAccount />
        </>
      )}
    </section>
  );
}
