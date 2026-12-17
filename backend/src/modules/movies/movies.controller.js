import * as moviesService from './movies.service.js';

export async function create(req, res) {
  const movie = await moviesService.createMovie(req.valid.body);
  res.status(201).json({ data: { movie } });
}

export async function listForAdmin(req, res) {
  const { movies, pagination } = await moviesService.listAdminMovies(req.valid.query);
  res.json({ data: { movies, pagination } });
}

export async function getForAdmin(req, res) {
  const movie = await moviesService.getMovieForAdmin(req.valid.params.movieId);
  res.json({ data: { movie } });
}

export async function update(req, res) {
  const movie = await moviesService.updateMovie(req.valid.params.movieId, req.valid.body);
  res.json({ data: { movie } });
}

export async function archive(req, res) {
  const { movie } = await moviesService.archiveMovie({
    actorUserId: req.auth.userId,
    movieId: req.valid.params.movieId,
    reason: req.valid.body.reason,
    requestId: req.id,
  });
  res.json({ data: { movie } });
}

export async function unarchive(req, res) {
  const { movie } = await moviesService.unarchiveMovie({
    actorUserId: req.auth.userId,
    movieId: req.valid.params.movieId,
    reason: req.valid.body.reason,
    requestId: req.id,
  });
  res.json({ data: { movie } });
}

export async function listPublic(req, res) {
  const { movies, pagination } = await moviesService.listPublicMovies(req.valid.query);
  res.json({ data: { movies, pagination } });
}

export async function getPublic(req, res) {
  const movie = await moviesService.getPublicMovie(req.valid.params.movieId);
  res.json({ data: { movie } });
}
