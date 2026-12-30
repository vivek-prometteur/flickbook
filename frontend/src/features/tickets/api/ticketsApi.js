import { api } from '@/lib/axios';

/** Admits the holder of a ticket, once (S11-03). Never retried: a second scan is refused. */
export async function scanTicket(token) {
  const { data } = await api.post('/tickets/scan', { token });
  return data.data.admission;
}
