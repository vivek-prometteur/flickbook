import { CircleX } from 'lucide-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { formatInstant } from '@/features/shows/format';
import { Select } from '@/components/ui/select';
import { Notice } from '@/components/common/Notice';
import { EmptyState, LoadError, Loading } from '@/components/common/QueryState';
import { PageHeader } from '../components/PageHeader';
import { ADMIN_MESSAGES } from '../messages';
import { listFailedJobs, QUEUES } from './jobsApi';

const PAGE_SIZE = 50;

// ADMIN only (guarded by RequireAuth). Read-only list.
export function AdminFailedJobsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const queue = QUEUES.includes(searchParams.get('queue')) ? searchParams.get('queue') : QUEUES[0];
  const offset = Math.max(0, Number.parseInt(searchParams.get('offset') ?? '0', 10) || 0);

  const query = useQuery({
    queryKey: ['admin', 'failed-jobs', queue, offset],
    queryFn: () => listFailedJobs({ queue, limit: PAGE_SIZE, offset }),
    placeholderData: keepPreviousData,
  });

  const go = (next) => setSearchParams({ queue, offset: String(Math.max(0, next)) });
  const total = query.data?.total ?? 0;

  return (
    <section className="space-y-4">
      <PageHeader title="Failed jobs" />

      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor="queue" className="text-sm font-medium">
          Queue
        </label>
        <Select
          id="queue"
          className="w-56"
          value={queue}
          onChange={(event) => setSearchParams({ queue: event.target.value })}
        >
          {QUEUES.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </Select>
        <Button variant="outline" disabled={query.isFetching} onClick={() => query.refetch()}>
          Refresh
        </Button>
      </div>

      {query.isPending && <Loading />}
      {query.isError && <LoadError query={query} messages={ADMIN_MESSAGES} />}
      {query.data && total === 0 && <EmptyState>No failed jobs in this queue.</EmptyState>}

      {query.data?.jobs.length > 0 && (
        <>
          <p className="text-sm text-muted-foreground">
            {offset + 1}–{offset + query.data.jobs.length} of {total}
          </p>
          <ul className="divide-y rounded-lg border bg-card">
            {query.data.jobs.map((job) => (
              <li key={job.id} className="space-y-2 p-4 text-sm">
                <p className="font-mono font-medium break-all">
                  {job.name} · {job.id}
                </p>
                <Notice Icon={CircleX} className="break-words text-destructive">
                  {job.failedReason}
                </Notice>
                <p className="text-muted-foreground">
                  Attempts {job.attemptsMade}/{job.maxAttempts} · created{' '}
                  {formatInstant(job.createdAt)}
                  {job.failedAt && ` · failed ${formatInstant(job.failedAt)}`}
                </p>
                <pre className="rounded break-all whitespace-pre-wrap bg-muted p-2 text-xs">
                  {JSON.stringify(job.data)}
                </pre>
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={offset === 0}
              onClick={() => go(offset - PAGE_SIZE)}
            >
              Newer
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => go(offset + PAGE_SIZE)}
            >
              Older
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
