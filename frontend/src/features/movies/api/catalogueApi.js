import { api } from '@/lib/axios';

// Public catalogue reads (cached by the API). Admin reads live in features/admin.

/** @returns {Promise<{ id: string, name: string, state: string }[]>} Alphabetical. */
export async function listCities() {
  const { data } = await api.get('/cities');
  return data.data.cities;
}

/**
 * @param {{ cityId?: string, search?: string, language?: string, status?: string,
 *   page?: number, pageSize?: number }} params `cityId`: only movies with a bookable show there.
 * @returns {Promise<{ movies: object[], pagination: object }>}
 */
export async function listMovies(params) {
  const { data } = await api.get('/movies', { params });
  return data.data;
}

export async function getMovie(movieId) {
  const { data } = await api.get(`/movies/${movieId}`);
  return data.data.movie;
}
