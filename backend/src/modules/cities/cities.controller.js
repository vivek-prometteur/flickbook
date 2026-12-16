import * as citiesService from './cities.service.js';

export async function list(req, res) {
  const cities = await citiesService.listCities();
  res.json({ data: { cities } });
}

export async function create(req, res) {
  const city = await citiesService.createCity(req.valid.body);
  res.status(201).json({ data: { city } });
}

export async function update(req, res) {
  const city = await citiesService.updateCity(req.valid.params.cityId, req.valid.body);
  res.json({ data: { city } });
}

export async function remove(req, res) {
  await citiesService.deleteCity({
    actorUserId: req.auth.userId,
    cityId: req.valid.params.cityId,
    requestId: req.id,
  });
  res.status(204).end();
}
