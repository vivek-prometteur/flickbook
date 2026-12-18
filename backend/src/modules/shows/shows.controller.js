import * as showsService from './shows.service.js';

export async function create(req, res) {
  const show = await showsService.createShow(req.valid.body);
  res.status(201).json({ data: { show } });
}

export async function reschedule(req, res) {
  const show = await showsService.rescheduleShow({
    actorUserId: req.auth.userId,
    showId: req.valid.params.showId,
    ...req.valid.body,
    requestId: req.id,
  });
  res.json({ data: { show } });
}
