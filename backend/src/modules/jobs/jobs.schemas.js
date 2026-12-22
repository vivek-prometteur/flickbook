import { z } from 'zod';
import { QueueNames } from '../../shared/queue/queues.js';

export const failedJobsQuerySchema = z.object({
  queue: z.enum(Object.values(QueueNames)),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
});
