import { api } from '@/lib/axios';

// Public show reads (S4-08, S4-09). Not cached by the API: bookability changes as cutoffs pass.

/**
 * A movie's bookable shows in one city on one date, grouped by theatre.
 * @param {string} movieId
 * @param {{ cityId: string, date?: string }} params `date` 'YYYY-MM-DD'; the API defaults to today.
 * @returns {Promise<{ movieId: string, cityId: string, date: string, theatres: object[] }>}
 */
export async function listShowsForMovie(movieId, params) {
  const { data } = await api.get(`/movies/${movieId}/shows`, { params });
  return data.data;
}

export async function getShow(showId) {
  const { data } = await api.get(`/shows/${showId}`);
  return data.data.show;
}

/**
 * `version`: the show's event number this map includes (S10-03, useLiveSeatMap).
 * @returns {Promise<{ showId: string, bookable: boolean, version: number, seats: object[] }>}
 */
export async function getSeatMap(showId) {
  const { data } = await api.get(`/shows/${showId}/seats`);
  return data.data;
}
