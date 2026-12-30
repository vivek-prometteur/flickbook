import { api } from '@/lib/axios';

// Must match the backend's QueueNames (docs/design/openapi.yaml, FailedJob.queue).
export const QUEUES = [
  'reservation-expiry',
  'maintenance',
  'payment-webhooks',
  'outbox',
  'refunds',
  'notifications',
];

/** One page of jobs that failed for good, newest first. */
export async function listFailedJobs({ queue, limit = 50, offset = 0 }) {
  const { data } = await api.get('/admin/jobs/failed', { params: { queue, limit, offset } });
  return data.data;
}
