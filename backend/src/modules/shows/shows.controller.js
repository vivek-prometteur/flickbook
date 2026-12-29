import * as showsService from './shows.service.js';

export async function create(req, res) {
  const show = await showsService.createShow(req.valid.body);
  res.status(201).json({ data: { show } });
}

export async function listForScreen(req, res) {
  const shows = await showsService.listShowsOfScreen(req.valid.query);
  res.json({ data: { shows } });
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

export async function cancel(req, res) {
  const show = await showsService.cancelShow({
    actorUserId: req.auth.userId,
    showId: req.valid.params.showId,
    ...req.valid.body,
    requestId: req.id,
  });
  res.json({ data: { show } });
}

export async function listForMovie(req, res) {
  const result = await showsService.listShowsForMovie({
    movieId: req.valid.params.movieId,
    ...req.valid.query,
  });
  res.json({ data: result });
}

export async function getPublic(req, res) {
  const show = await showsService.getPublicShow(req.valid.params.showId);
  res.json({ data: { show } });
}

export async function getSeatMap(req, res) {
  const seatMap = await showsService.getSeatMap(req.valid.params.showId);
  res.json({ data: seatMap });
}
