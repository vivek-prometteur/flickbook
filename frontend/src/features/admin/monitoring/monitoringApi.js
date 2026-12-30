import { api } from '@/lib/axios';

/** The state of the system in numbers, read now. */
export async function getMonitoringOverview() {
  const { data } = await api.get('/admin/monitoring');
  return data.data;
}
