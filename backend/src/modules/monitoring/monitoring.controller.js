import * as monitoringService from './monitoring.service.js';

export async function getOverview(req, res) {
  res.set('Cache-Control', 'no-store');
  res.json({ data: await monitoringService.getOverview() });
}
