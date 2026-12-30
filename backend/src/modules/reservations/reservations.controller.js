import * as reservationsService from './reservations.service.js';

export async function create(req, res) {
  const reservation = await reservationsService.createReservation({
    userId: req.auth.userId,
    ...req.valid.body,
  });
  res.status(201).json({ data: { reservation } });
}

export async function listLive(req, res) {
  const reservations = await reservationsService.listLiveReservations({
    userId: req.auth.userId,
    showId: req.valid.query.showId,
  });
  res.json({ data: { reservations } });
}

export async function get(req, res) {
  const reservation = await reservationsService.getReservation({
    userId: req.auth.userId,
    reservationId: req.valid.params.reservationId,
  });
  res.json({ data: { reservation } });
}

export async function release(req, res) {
  await reservationsService.releaseReservation({
    userId: req.auth.userId,
    reservationId: req.valid.params.reservationId,
  });
  res.status(204).end();
}
