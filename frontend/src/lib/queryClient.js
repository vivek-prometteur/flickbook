import { QueryClient } from '@tanstack/react-query';

const NO_RETRY_STATUSES = new Set([400, 401, 403, 404, 409, 422]);

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        refetchOnWindowFocus: false,
        // Retry network/5xx blips once; a client error will not change on retry.
        retry: (failureCount, error) =>
          failureCount < 1 && !NO_RETRY_STATUSES.has(error?.response?.status),
      },
      mutations: {
        // Mutations are never retried automatically; retryable ones use idempotency keys.
        retry: false,
      },
    },
  });
}
