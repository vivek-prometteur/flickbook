import * as jobsService from './jobs.service.js';

export async function listFailedJobs(req, res) {
  const result = await jobsService.listFailedJobs(req.valid.query);
  res.json({ data: result });
}
