import { useQuery } from '@tanstack/react-query';
import { LoadError, Loading } from '@/components/common/QueryState';
import { Facts, Table } from '../support/parts';
import { getMonitoringOverview } from './monitoringApi';

const REFRESH_MS = 30000;

/** { SUCCEEDED: 3, FAILED: 1 } → "SUCCEEDED 3, FAILED 1" */
const counts = (byName) =>
  Object.entries(byName)
    .map(([name, n]) => `${name} ${n}`)
    .join(', ') || 'None';

const ms = (value) => (value === null ? '–' : `≤ ${value} ms`);
const backlog = ({ pending, overdueSeconds }) =>
  `${pending} waiting${overdueSeconds > 0 ? `, ${overdueSeconds} s late` : ''}`;

function Unavailable({ what }) {
  return (
    <p role="alert" className="text-destructive">
      {what} cannot be read right now.
    </p>
  );
}

function Requests({ http, pool }) {
  return (
    <section className="space-y-2">
      <h2 className="text-xl font-semibold">Requests, last {http.minutes} minutes</h2>
      <p className="text-sm text-muted-foreground">
        Only of the API process that answered this page.
      </p>
      <Facts
        rows={[
          ['Requests', http.requests],
          ['Server errors', http.serverErrors],
          ['Half are answered in', ms(http.p50Ms)],
          ['95% are answered in', ms(http.p95Ms)],
          ['Conflicts (409)', counts(http.conflicts)],
          [
            'Database connections',
            `${pool.using} of ${pool.max} in use, ${pool.waiting} callers waiting`,
          ],
        ]}
      />
      {http.routes.length > 0 && (
        <Table label="Requests by endpoint" columns={['Endpoint', 'Requests', 'Errors', '95% in']}>
          {http.routes.map((route) => (
            <tr key={route.route}>
              <td className="font-mono">{route.route}</td>
              <td>{route.requests}</td>
              <td>{route.serverErrors}</td>
              <td>{ms(route.p95Ms)}</td>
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
      columns={['Queue', 'Waiting', 'Running', 'Planned', 'Failed', 'Oldest is late by']}
    >
      {queues.map((queue) => (
        <tr key={queue.name}>
          <td className="font-mono">{queue.name}</td>
          <td>{queue.waiting}</td>
          <td>{queue.active}</td>
          <td>{queue.delayed}</td>
          <td>{queue.failed}</td>
          <td>{queue.overdueSeconds} s</td>
        </tr>
      ))}
    </Table>
  );
}

/** System status (S12-05). ADMIN only (guarded by RequireAuth); minimal UI until the redesign. */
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
      <h1 className="text-2xl font-bold tracking-tight">System status</h1>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Payments and refunds</h2>
        {database ? (
          <Facts
            rows={[
              ['Payments, last 24 hours', counts(database.paymentsLastDay)],
              ['Payments, last hour', counts(database.paymentsLastHour)],
              ['Payments that need a person', database.needPerson.payments],
              ['Refunds that need a person', database.needPerson.refunds],
              ['Refunds not completed', counts(database.openRefunds)],
              ['Razorpay webhooks not processed', database.unfinishedWebhooks],
              ['Events', backlog(database.outbox)],
              ['Emails', backlog(database.notifications)],
            ]}
          />
        ) : (
          <Unavailable what="PostgreSQL" />
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-xl font-semibold">Background jobs</h2>
        {queues ? <Queues queues={queues} /> : <Unavailable what="The job queue" />}
      </section>

      <Requests http={http} pool={pool} />
    </section>
  );
}
