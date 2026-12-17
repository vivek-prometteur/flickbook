import * as showsService from './shows.service.js';

export async function create(req, res) {
  const show = await showsService.createShow(req.valid.body);
  res.status(201).json({ data: { show } });
}
