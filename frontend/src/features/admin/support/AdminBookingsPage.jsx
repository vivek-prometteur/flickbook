import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { formatInstant, formatPaise } from '@/features/shows/format';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { RawStatus, RefundCell, Table } from './parts';
import { SearchForm } from './SearchForm';
import { BOOKING_STATUSES, searchBookings } from './supportApi';

const FIELDS = [
  { name: 'search', label: 'Search', hint: 'Reference, email, id or Razorpay id' },
  { name: 'status', label: 'Status', options: BOOKING_STATUSES },
];

// ADMIN only. Minimal UI until the redesign.
export function AdminBookingsPage() {
  const [filters, update] = useUrlFilters(['search', 'status']);
  const query = useQuery({
    queryKey: ['admin', 'bookings', filters],
    queryFn: () => searchBookings(filters),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <h1 className="type-page">Bookings</h1>
      <SearchForm fields={FIELDS} filters={filters} onSubmit={update} />
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} />}
      {query.data?.bookings.length === 0 && <EmptyState>No bookings found.</EmptyState>}
      {query.data?.bookings.length > 0 && (
        <Table
          label="Bookings"
          columns={['Reference', 'Status', 'Customer', 'Show', 'Total', 'Refund', 'Booked']}
        >
          {query.data.bookings.map((booking) => (
            <tr key={booking.id}>
              <td>
                <Link to={`/admin/bookings/${booking.id}`} className="font-mono underline">
                  {booking.reference}
                </Link>
              </td>
              <td>
                <RawStatus>{booking.status}</RawStatus>
              </td>
              <td>{booking.user.email}</td>
              <td>
                {booking.show.movieTitle}, {formatInstant(booking.show.startTime)}
              </td>
              <td>{formatPaise(booking.totalPaise)}</td>
              <td>
                <RefundCell refund={booking.refund} />
              </td>
              <td>{formatInstant(booking.createdAt)}</td>
            </tr>
          ))}
        </Table>
      )}
      <Pagination pagination={query.data?.pagination} onPage={(page) => update({ page })} />
    </section>
  );
}
