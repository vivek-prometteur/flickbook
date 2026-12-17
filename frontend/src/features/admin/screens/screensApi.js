import { api } from '@/lib/axios';

export async function listScreens(theatreId) {
  const { data } = await api.get(`/admin/theatres/${theatreId}/screens`);
  return data.data.screens;
}

/** @param {{ theatreId: string, name: string, rows: object[] }} params */
export async function createScreen({ theatreId, name, rows }) {
  const { data } = await api.post(`/admin/theatres/${theatreId}/screens`, { name, rows });
  return data.data.screen;
}

/** The screen with the seats of its current layout. */
export async function getScreen(screenId) {
  const { data } = await api.get(`/admin/screens/${screenId}`);
  return data.data.screen;
}

export async function renameScreen(screenId, name) {
  const { data } = await api.patch(`/admin/screens/${screenId}`, { name });
  return data.data.screen;
}

/** Saves the rows as a new layout version (audited with the reason). */
export async function replaceLayout(screenId, { rows, reason }) {
  const { data } = await api.put(`/admin/screens/${screenId}/layout`, { rows, reason });
  return data.data.screen;
}

export async function deleteScreen(screenId) {
  await api.delete(`/admin/screens/${screenId}`);
}
