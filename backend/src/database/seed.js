// Development sample data: cities, theatres, screens, movies and the next days' shows.
// Run with `npm run seed`. Refuses NODE_ENV=production.
//
// - Everything goes through the module services (after the same Zod schemas the API uses), so
//   every rule applies: layouts are expanded, show times resolved in the theatre zone, prices
//   checked, show_seats created, caches invalidated.
// - Safe to re-run: existing rows are found by name and reused; a show that would overlap, start
//   inside the booking cutoff or before its movie's release is skipped. Re-running on a later day
//   adds that day's shows.
// - Seats are all AVAILABLE: holds and bookings come from reservations (Sprint 5), never seeded.
import { QueryTypes } from 'sequelize';
import { DateTime } from 'luxon';
import { env } from '../config/env.js';
import { closeDatabase, sequelize } from '../config/database.js';
import { logger } from '../config/logger.js';
import { closeRedis, connectRedis } from '../config/redis.js';
import * as citiesService from '../modules/cities/cities.service.js';
import { createCityBodySchema } from '../modules/cities/cities.schemas.js';
import * as theatresService from '../modules/theatres/theatres.service.js';
import { createTheatreBodySchema } from '../modules/theatres/theatres.schemas.js';
import * as screensService from '../modules/screens/screens.service.js';
import { createScreenBodySchema } from '../modules/screens/screens.schemas.js';
import * as moviesService from '../modules/movies/movies.service.js';
import { createMovieBodySchema } from '../modules/movies/movies.schemas.js';
import * as showsService from '../modules/shows/shows.service.js';
import { createShowBodySchema } from '../modules/shows/shows.schemas.js';

const ZONE = 'Asia/Kolkata';
const DAYS = 4; // today and the next 3 days, on the theatre clock
const SKIPPED_SHOW_CODES = new Set(['SHOW_OVERLAP', 'SHOW_START_TOO_SOON', 'SHOW_BEFORE_RELEASE']);

const today = DateTime.now().setZone(ZONE).startOf('day');
const isoDay = (offset) => today.plus({ days: offset }).toISODate();

const LARGE_LAYOUT = [
  ...['A', 'B', 'C', 'D', 'E', 'F'].map((label) => ({
    label,
    category: 'STANDARD',
    seats: 16,
    aisleAfter: [4, 12],
    disabled: label === 'A' ? [1, 16] : [],
  })),
  ...['G', 'H', 'J'].map((label) => ({
    label,
    category: 'PREMIUM',
    seats: 16,
    aisleAfter: [4, 12],
  })),
  { label: 'K', category: 'RECLINER', seats: 8, aisleAfter: [4] },
];

const SMALL_LAYOUT = [
  ...['A', 'B', 'C', 'D', 'E'].map((label) => ({
    label,
    category: 'STANDARD',
    seats: 12,
    aisleAfter: [6],
  })),
  ...['F', 'G'].map((label) => ({ label, category: 'PREMIUM', seats: 12, aisleAfter: [6] })),
];

const CITIES = [
  {
    name: 'Bengaluru',
    state: 'Karnataka',
    theatres: [
      { name: 'Lakeview Cinemas', address: '12 Lake Road, Indiranagar, Bengaluru' },
      { name: 'Starlight Multiplex', address: '88 Ring Road, Whitefield, Bengaluru' },
    ],
  },
  {
    name: 'Pune',
    state: 'Maharashtra',
    theatres: [{ name: 'Riverside Screens', address: '5 River View, Koregaon Park, Pune' }],
  },
  {
    name: 'Ahmedabad',
    state: 'Gujarat',
    theatres: [{ name: 'Sabar Cineplex', address: '21 Ashram Road, Navrangpura, Ahmedabad' }],
  },
];

const SCREENS = [
  { name: 'Audi 1', rows: LARGE_LAYOUT, times: ['09:30', '13:00', '16:30', '20:00', '23:30'] },
  { name: 'Audi 2', rows: SMALL_LAYOUT, times: ['10:15', '14:00', '18:00', '22:00'] },
];

const PRICES = {
  'Audi 1': { STANDARD: 22000, PREMIUM: 32000, RECLINER: 55000 },
  'Audi 2': { STANDARD: 18000, PREMIUM: 26000 },
};

// Fictional titles. releaseOffset is days from today; the last one has no shows (coming soon).
const MOVIES = [
  {
    title: 'Orbit Nine',
    language: 'en',
    durationMinutes: 148,
    certification: 'UA 13+',
    releaseOffset: -20,
  },
  {
    title: 'The Last Monsoon',
    language: 'hi',
    durationMinutes: 162,
    certification: 'UA',
    releaseOffset: -10,
  },
  {
    title: 'Kaveri Nights',
    language: 'kn',
    durationMinutes: 135,
    certification: 'U',
    releaseOffset: -3,
  },
  {
    title: 'Silent Harbour',
    language: 'ta',
    durationMinutes: 121,
    certification: 'A',
    releaseOffset: 2,
  },
  {
    title: 'Paper Kites',
    language: 'te',
    durationMinutes: 140,
    certification: 'UA 7+',
    releaseOffset: 30,
    noShows: true,
  },
].map((movie) => ({
  ...movie,
  description: `${movie.title} — sample movie for development.`,
}));

async function findId(sql, replacements) {
  const [row] = await sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  return row?.id ?? null;
}

async function findOrCreate(label, find, create, counts) {
  const existing = await find();
  if (existing) return existing;
  const created = await create();
  counts[label] = (counts[label] ?? 0) + 1;
  return created.id;
}

async function main() {
  if (env.NODE_ENV === 'production') throw new Error('Refusing to seed a production database');
  const counts = {};
  const skipped = {};

  const movies = [];
  for (const { releaseOffset, noShows, ...fields } of MOVIES) {
    const id = await findOrCreate(
      'movies',
      () => findId('SELECT id FROM movies WHERE lower(title) = lower(:title)', fields),
      () =>
        moviesService.createMovie(
          createMovieBodySchema.parse({ ...fields, releaseDate: isoDay(releaseOffset) }),
        ),
      counts,
    );
    if (!noShows) movies.push(id);
  }

  let slot = 0;
  for (const city of CITIES) {
    const cityId = await findOrCreate(
      'cities',
      () => findId('SELECT id FROM cities WHERE lower(name) = lower(:name)', city),
      () =>
        citiesService.createCity(
          createCityBodySchema.parse({ name: city.name, state: city.state }),
        ),
      counts,
    );

    for (const theatre of city.theatres) {
      const theatreId = await findOrCreate(
        'theatres',
        () =>
          findId('SELECT id FROM theatres WHERE city_id = :cityId AND lower(name) = lower(:name)', {
            cityId,
            name: theatre.name,
          }),
        () =>
          theatresService.createTheatre(
            createTheatreBodySchema.parse({ ...theatre, cityId, timezone: ZONE }),
          ),
        counts,
      );

      for (const screen of SCREENS) {
        const screenId = await findOrCreate(
          'screens',
          () =>
            findId(
              'SELECT id FROM screens WHERE theatre_id = :theatreId AND lower(name) = lower(:name)',
              { theatreId, name: screen.name },
            ),
          () =>
            screensService.createScreen({
              theatreId,
              ...createScreenBodySchema.parse({ name: screen.name, rows: screen.rows }),
            }),
          counts,
        );

        for (let day = 0; day < DAYS; day += 1) {
          for (const time of screen.times) {
            const movieId = movies[slot % movies.length];
            slot += 1;
            try {
              await showsService.createShow(
                createShowBodySchema.parse({
                  movieId,
                  screenId,
                  localStart: `${isoDay(day)}T${time}`,
                  prices: PRICES[screen.name],
                }),
              );
              counts.shows = (counts.shows ?? 0) + 1;
            } catch (error) {
              if (!SKIPPED_SHOW_CODES.has(error.code)) throw error;
              skipped[error.code] = (skipped[error.code] ?? 0) + 1;
            }
          }
        }
      }
    }
  }

  console.log('Created:', counts);
  console.log('Shows skipped:', skipped);
}

try {
  await connectRedis(logger);
  await main();
} finally {
  await closeDatabase();
  await closeRedis();
}
