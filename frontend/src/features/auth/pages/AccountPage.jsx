import { PageTitle } from '@/components/common/PageTitle';
import { ChevronRight, Ticket } from 'lucide-react';
import { Link } from 'react-router';
import { DeleteAccount } from '../components/DeleteAccount';
import { useAuth } from '../hooks/useAuth';
import { Roles } from '../roles';

// Signed-in only.
export function AccountPage() {
  const { user } = useAuth();
  const isCustomer = user.role === Roles.CUSTOMER;
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageTitle>My account</PageTitle>
      <h1 className="type-page">My account</h1>
      <section aria-labelledby="details" className="space-y-4 rounded-lg border bg-card p-5">
        <h2 id="details" className="type-section">
          Your details
        </h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          <div className="min-w-0">
            <dt className="text-sm text-muted-foreground">Name</dt>
            <dd className="font-medium break-words">{user.fullName}</dd>
          </div>
          <div className="min-w-0">
            <dt className="text-sm text-muted-foreground">Email</dt>
            <dd className="font-medium break-words">{user.email}</dd>
          </div>
        </dl>
      </section>
      {isCustomer && (
        <>
          <Link
            to="/bookings"
            className="flex items-center gap-3 rounded-lg border bg-card p-5 hover:bg-accent"
          >
            <Ticket aria-hidden="true" className="size-5 shrink-0" />
            <span className="flex-1">
              <span className="block font-semibold">My bookings</span>
              <span className="block text-sm text-muted-foreground">Tickets and refunds</span>
            </span>
            <ChevronRight aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
          </Link>
          {/* Apart from the rest: nobody should come here by accident. */}
          <div className="mt-12 border-t pt-8">
            <DeleteAccount />
          </div>
        </>
      )}
    </div>
  );
}
