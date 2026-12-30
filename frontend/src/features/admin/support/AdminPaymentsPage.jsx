import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { PaymentsTable } from './PaymentsTable';
import { SearchForm } from './SearchForm';
import { PAYMENT_STATUSES, searchPayments } from './supportApi';

const FIELDS = [
  { name: 'search', label: 'Search', hint: 'Email, booking reference, id or Razorpay id' },
  { name: 'status', label: 'Status', options: PAYMENT_STATUSES },
];

// ADMIN only: also payments that never became a booking. Minimal UI until the redesign.
export function AdminPaymentsPage() {
  const [filters, update] = useUrlFilters(['search', 'status']);
  const query = useQuery({
    queryKey: ['admin', 'payments', filters],
    queryFn: () => searchPayments(filters),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <h1 className="type-page">Payments</h1>
      <p className="text-sm">
        <Link to="/admin/reconciliation" className="underline">
          Payments and refunds that need a person
        </Link>
      </p>
      <SearchForm fields={FIELDS} filters={filters} onSubmit={update} />
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} />}
      {query.data?.payments.length === 0 && <EmptyState>No payments found.</EmptyState>}
      {query.data?.payments.length > 0 && <PaymentsTable payments={query.data.payments} />}
      <Pagination pagination={query.data?.pagination} onPage={(page) => update({ page })} />
    </section>
  );
}
