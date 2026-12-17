import { api } from '@/lib/axios';

/**
 * @param {{ search?: string, status?: string, page?: number, pageSize?: number }} params
 * @returns {Promise<{ movies: object[], pagination: object }>} Archived movies included.
 */
export async function listMovies(params) {
  const { data } = await api.get('/admin/movies', { params });
  return data.data;
}

export async function getMovie(movieId) {
  const { data } = await api.get(`/admin/movies/${movieId}`);
  return data.data.movie;
}

export async function createMovie(values) {
  const { data } = await api.post('/admin/movies', values);
  return data.data.movie;
}

export async function updateMovie(movieId, values) {
  const { data } = await api.patch(`/admin/movies/${movieId}`, values);
  return data.data.movie;
}

/** @param {{ movieId: string, archive: boolean, reason: string }} params */
export async function setMovieArchived({ movieId, archive, reason }) {
  const action = archive ? 'archive' : 'unarchive';
  const { data } = await api.post(`/admin/movies/${movieId}/${action}`, { reason });
  return data.data.movie;
}
