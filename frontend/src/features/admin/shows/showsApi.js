import { api } from '@/lib/axios';

/** Shows of one screen that have not ended, any status, by start (with `version`). */
export async function listScreenShows(screenId) {
  const { data } = await api.get('/admin/shows', { params: { screenId } });
  return data.data.shows;
}

/**
 * @param {{ movieId: string, screenId: string, localStart: string,
 *   prices: Record<string, number> }} values localStart on the theatre's clock; prices in paise.
 */
export async function createShow(values) {
  const { data } = await api.post('/admin/shows', values);
  return data.data.show;
}

/** @param {string} showId @param {{ version: number, localStart: string, reason: string }} values */
export async function rescheduleShow(showId, values) {
  const { data } = await api.patch(`/admin/shows/${showId}`, values);
  return data.data.show;
}

/** @param {string} showId @param {{ version: number, reason: string }} values */
export async function cancelShow(showId, values) {
  const { data } = await api.post(`/admin/shows/${showId}/cancel`, values);
  return data.data.show;
}
