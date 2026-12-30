import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Pagination } from '@/components/common/Pagination';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { formatInstant } from '@/features/shows/format';
import { useUrlFilters } from '@/lib/useUrlFilters';
import { PageHeader } from '../components/PageHeader';
import { SearchForm } from '../components/SearchForm';
import { Table } from '../components/Table';
import { Recorded } from './parts';
import { AUDIT_ACTIONS, AUDIT_ENTITIES, listAuditEntries } from './supportApi';

const FIELDS = [
  { name: 'action', label: 'Action', options: AUDIT_ACTIONS },
  { name: 'entityType', label: 'Changed thing', options: AUDIT_ENTITIES },
  { name: 'entityId', label: 'Its id' },
  { name: 'actorUserId', label: 'Done by (user id)' },
];

// ADMIN only, newest first. Read-only: the log is append-only.
export function AdminAuditLogPage() {
  const [filters, update] = useUrlFilters(FIELDS.map(({ name }) => name));
  const query = useQuery({
    queryKey: ['admin', 'audit-log', filters],
    queryFn: () => listAuditEntries(filters),
    placeholderData: keepPreviousData,
  });
  return (
    <section className="space-y-4">
      <PageHeader title="Audit log" />
      <SearchForm fields={FIELDS} filters={filters} onSubmit={update} />
      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} />}
      {query.data?.entries.length === 0 && <EmptyState>No entries found.</EmptyState>}
      {query.data?.entries.length > 0 && (
        <Table
          label="Audit log"
          columns={['When', 'Action', 'Changed thing', 'Done by', 'Reason', 'Before', 'After']}
        >
          {query.data.entries.map((entry) => (
            <tr key={entry.id}>
              <td className="whitespace-nowrap">{formatInstant(entry.createdAt)}</td>
              <td>{entry.action}</td>
              <td>
                {entry.entityType}
                <br />
                <span className="font-mono text-xs">{entry.entityId}</span>
              </td>
              <td>{entry.actorEmail ?? entry.actorType}</td>
              <td className="min-w-40">{entry.reason ?? '–'}</td>
              <td>
                <Recorded value={entry.before} />
              </td>
              <td>
                <Recorded value={entry.after} />
                <Recorded value={entry.metadata} />
              </td>
            </tr>
          ))}
        </Table>
      )}
      <Pagination pagination={query.data?.pagination} onPage={(page) => update({ page })} />
    </section>
  );
}
