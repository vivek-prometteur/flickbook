import * as theatresService from './theatres.service.js';

export async function create(req, res) {
  const theatre = await theatresService.createTheatre(req.valid.body);
  res.status(201).json({ data: { theatre } });
}

export async function list(req, res) {
  const theatres = await theatresService.listTheatres(req.valid.query.cityId);
  res.json({ data: { theatres } });
}

export async function get(req, res) {
  const theatre = await theatresService.getTheatre(req.valid.params.theatreId);
  res.json({ data: { theatre } });
}

export async function update(req, res) {
  const theatre = await theatresService.updateTheatre(req.valid.params.theatreId, req.valid.body);
  res.json({ data: { theatre } });
}

export async function remove(req, res) {
  await theatresService.deleteTheatre({
    actorUserId: req.auth.userId,
    theatreId: req.valid.params.theatreId,
    requestId: req.id,
  });
  res.status(204).end();
}
