import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { PageHeader } from '../components/PageHeader';
import { SearchForm } from '../components/SearchForm';
import { PaymentsTable } from './PaymentsTable';
import { PAYMENT_STATUSES, searchPayments } from './supportApi';

const FIELDS = [
  { name: 'search', label: 'Search', hint: 'Email, booking reference, id or Razorpay id' },
  { name: 'status', label: 'Status', options: PAYMENT_STATUSES },
];

// ADMIN only: also payments that never became a booking.
export function AdminPaymentsPage() {
  const [filters, update] = useUrlFilters(['search', 'status']);
  const query = useQuery({
    queryKey: ['admin', 'payments', filters],
    queryFn: () => searchPayments(filters),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <PageHeader title="Payments" />
      <p className="text-sm">
        <Link to="/admin/reconciliation" className="inline-block underline pointer-coarse:py-3">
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
