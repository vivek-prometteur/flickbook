import { Link } from 'react-router';

// ADMIN only (guarded by RequireAuth). Plain links until the UI redesign.
export function AdminHomePage() {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold tracking-tight">Admin</h1>
      <ul className="list-disc space-y-1 pl-6">
        <li>
          <Link to="/admin/movies" className="underline">
            Movies
          </Link>
        </li>
        <li>
          <Link to="/admin/cities" className="underline">
            Cities, theatres and screens
          </Link>
        </li>
        <li>
          <Link to="/admin/bookings" className="underline">
            Bookings
          </Link>
        </li>
        <li>
          <Link to="/admin/payments" className="underline">
            Payments
          </Link>
        </li>
        <li>
          <Link to="/admin/reconciliation" className="underline">
            Reconciliation queue
          </Link>
        </li>
        <li>
          <Link to="/admin/audit-log" className="underline">
            Audit log
          </Link>
        </li>
        <li>
          <Link to="/admin/jobs/failed" className="underline">
            Failed background jobs
          </Link>
        </li>
        <li>
          <Link to="/admin/monitoring" className="underline">
            System status
          </Link>
        </li>
      </ul>
    </section>
  );
}
