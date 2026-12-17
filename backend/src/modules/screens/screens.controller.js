import * as screensService from './screens.service.js';

export async function create(req, res) {
  const screen = await screensService.createScreen({
    theatreId: req.valid.params.theatreId,
    ...req.valid.body,
  });
  res.status(201).json({ data: { screen } });
}

export async function list(req, res) {
  const screens = await screensService.listScreens(req.valid.params.theatreId);
  res.json({ data: { screens } });
}

export async function get(req, res) {
  const screen = await screensService.getScreen(req.valid.params.screenId);
  res.json({ data: { screen } });
}

export async function rename(req, res) {
  const screen = await screensService.renameScreen(req.valid.params.screenId, req.valid.body.name);
  res.json({ data: { screen } });
}

export async function replaceLayout(req, res) {
  const screen = await screensService.replaceLayout({
    actorUserId: req.auth.userId,
    screenId: req.valid.params.screenId,
    rows: req.valid.body.rows,
    reason: req.valid.body.reason,
    requestId: req.id,
  });
  res.json({ data: { screen } });
}

export async function remove(req, res) {
  await screensService.deleteScreen({
    actorUserId: req.auth.userId,
    screenId: req.valid.params.screenId,
    requestId: req.id,
  });
  res.status(204).end();
}
