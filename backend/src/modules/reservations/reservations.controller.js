import * as reservationsService from './reservations.service.js';

export async function create(req, res) {
  const reservation = await reservationsService.createReservation({
    userId: req.auth.userId,
    ...req.valid.body,
  });
  res.status(201).json({ data: { reservation } });
}
