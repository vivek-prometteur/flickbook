import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { FormError } from '@/components/common/FormError';
import { LoadError, Loading } from '@/components/common/QueryState';
import { StatusBadge } from '@/components/common/StatusBadge';
import { Facts } from '../components/Facts';
import { PageHeader } from '../components/PageHeader';
import { NumberCell, Table } from '../components/Table';
import { getMonitoringOverview } from './monitoringApi';

const REFRESH_MS = 30000;

/** { SUCCEEDED: 3, FAILED: 1 } → "SUCCEEDED 3, FAILED 1" */
const counts = (byName) =>
  Object.entries(byName)
    .map(([name, n]) => `${name} ${n}`)
    .join(', ') || 'None';

const ms = (value) => (value === null ? '–' : `≤ ${value} ms`);
const timeFormat = new Intl.DateTimeFormat('en-IN', { timeStyle: 'medium' });

/** A number that should be 0: a red mark when it is not, with a way to look closer. */
function Problems({ count, to }) {
  if (count === 0) return 0;
  const badge = <StatusBadge tone="bad">{count}</StatusBadge>;
  return to ? (
    <Link to={to} className="inline-flex items-center gap-2 underline">
      {badge} Look
    </Link>
  ) : (
    badge
  );
}

/** Seconds late: marked, but not as a failure, since work catches up by itself. */
function Late({ seconds }) {
  return seconds > 0 ? <StatusBadge tone="waiting">{seconds} s late</StatusBadge> : 'On time';
}

function Backlog({ pending, overdueSeconds }) {
  return (
    <>
      {pending} waiting {overdueSeconds > 0 && <Late seconds={overdueSeconds} />}
    </>
  );
}

function Unavailable({ what }) {
  return <FormError error={{ message: `${what} cannot be read right now.` }} />;
}

function Requests({ http, pool }) {
  return (
    <section className="space-y-2">
      <h2 className="type-section">Requests, last {http.minutes} minutes</h2>
      <p className="text-sm text-muted-foreground">
        Only of the API process that answered this page.
      </p>
      <Facts
        rows={[
          ['Requests', http.requests],
          ['Server errors', <Problems count={http.serverErrors} />],
          ['Half are answered in', ms(http.p50Ms)],
          ['95% are answered in', ms(http.p95Ms)],
          ['Conflicts (409)', counts(http.conflicts)],
          [
            'Database connections',
            <>
              {pool.using} of {pool.max} in use{' '}
              {pool.waiting > 0 && (
                <StatusBadge tone="waiting">{pool.waiting} callers waiting</StatusBadge>
              )}
            </>,
          ],
        ]}
      />
      {http.routes.length > 0 && (
        <Table
          label="Requests by endpoint"
          columns={[
            'Endpoint',
            { name: 'Requests', number: true },
            { name: 'Errors', number: true },
            { name: '95% in', number: true },
          ]}
        >
          {http.routes.map((route) => (
            <tr key={route.route}>
              <td className="font-mono">{route.route}</td>
              <NumberCell>{route.requests}</NumberCell>
              <NumberCell>
                <Problems count={route.serverErrors} />
              </NumberCell>
              <NumberCell>{ms(route.p95Ms)}</NumberCell>
            </tr>
          ))}
        </Table>
      )}
    </section>
  );
}

function Queues({ queues }) {
  return (
    <Table
      label="Queues"
      columns={[
        'Queue',
        ...['Waiting', 'Running', 'Planned', 'Failed', 'Oldest'].map((name) => ({
          name,
          number: true,
        })),
      ]}
    >
      {queues.map((queue) => (
        <tr key={queue.name}>
          <td className="font-mono">{queue.name}</td>
          <NumberCell>{queue.waiting}</NumberCell>
          <NumberCell>{queue.active}</NumberCell>
          <NumberCell>{queue.delayed}</NumberCell>
          <NumberCell>
            <Problems count={queue.failed} to={`/admin/jobs/failed?queue=${queue.name}`} />
          </NumberCell>
          <NumberCell>
            <Late seconds={queue.overdueSeconds} />
          </NumberCell>
        </tr>
      ))}
    </Table>
  );
}

/** System status (S12-05). ADMIN only (guarded by RequireAuth). */
export function AdminMonitoringPage() {
  const query = useQuery({
    queryKey: ['admin', 'monitoring'],
    queryFn: getMonitoringOverview,
    refetchInterval: REFRESH_MS,
  });
  if (query.isPending) return <Loading />;
  if (query.isError) return <LoadError query={query} />;

  const { http, pool, database, queues } = query.data;
  return (
    <section className="space-y-6">
      <PageHeader
        title="System status"
        note={`Read at ${timeFormat.format(query.dataUpdatedAt)}, again every 30 seconds`}
      />

      <section className="space-y-2">
        <h2 className="type-section">Payments and refunds</h2>
        {database ? (
          <Facts
            rows={[
              ['Payments, last 24 hours', counts(database.paymentsLastDay)],
              ['Payments, last hour', counts(database.paymentsLastHour)],
              [
                'Payments that need a person',
                <Problems count={database.needPerson.payments} to="/admin/reconciliation" />,
              ],
              [
                'Refunds that need a person',
                <Problems count={database.needPerson.refunds} to="/admin/reconciliation" />,
              ],
              ['Refunds not completed', counts(database.openRefunds)],
              ['Razorpay webhooks not processed', database.unfinishedWebhooks],
              ['Events', <Backlog {...database.outbox} />],
              ['Emails', <Backlog {...database.notifications} />],
            ]}
          />
        ) : (
          <Unavailable what="PostgreSQL" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="type-section">Background jobs</h2>
        {queues ? <Queues queues={queues} /> : <Unavailable what="The job queue" />}
      </section>

      <Requests http={http} pool={pool} />
    </section>
  );
}
