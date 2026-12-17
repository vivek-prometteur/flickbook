import { api } from '@/lib/axios';

/** Public, cached list (the API invalidates it on every city write). */
export async function listCities() {
  const { data } = await api.get('/cities');
  return data.data.cities;
}

export async function createCity(values) {
  const { data } = await api.post('/admin/cities', values);
  return data.data.city;
}

export async function updateCity(cityId, values) {
  const { data } = await api.patch(`/admin/cities/${cityId}`, values);
  return data.data.city;
}

export async function deleteCity(cityId) {
  await api.delete(`/admin/cities/${cityId}`);
}

export async function listTheatres(cityId) {
  const { data } = await api.get('/admin/theatres', { params: { cityId } });
  return data.data.theatres;
}

export async function getTheatre(theatreId) {
  const { data } = await api.get(`/admin/theatres/${theatreId}`);
  return data.data.theatre;
}

export async function createTheatre(values) {
  const { data } = await api.post('/admin/theatres', values);
  return data.data.theatre;
}

export async function updateTheatre(theatreId, values) {
  const { data } = await api.patch(`/admin/theatres/${theatreId}`, values);
  return data.data.theatre;
}

export async function deleteTheatre(theatreId) {
  await api.delete(`/admin/theatres/${theatreId}`);
}
