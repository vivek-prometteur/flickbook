import { useAuth } from '../hooks/useAuth';

// Signed-in only. Booking history joins it in S11-04.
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
    </section>
  );
}
