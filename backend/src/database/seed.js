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
const DAYS = 5; // today and the next 4 days, on the theatre clock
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

const PREMIUM_LAYOUT = [
  ...['A', 'B', 'C'].map((label) => ({ label, category: 'PREMIUM', seats: 10, aisleAfter: [5] })),
  ...['D', 'E'].map((label) => ({ label, category: 'RECLINER', seats: 8, aisleAfter: [4] })),
];

// Gaps leave room for the longest film below (197 min) plus the 20-minute cleaning buffer (D15).
const SCREENS = [
  {
    name: 'Audi 1',
    rows: LARGE_LAYOUT,
    times: ['09:00', '12:45', '16:30', '20:15', '23:55'],
    prices: { STANDARD: 28000, PREMIUM: 38000, RECLINER: 65000 },
  },
  {
    name: 'Audi 2',
    rows: SMALL_LAYOUT,
    times: ['10:00', '14:00', '18:00', '22:00'],
    prices: { STANDARD: 22000, PREMIUM: 32000 },
  },
  {
    name: 'Audi 3 Luxe',
    rows: PREMIUM_LAYOUT,
    times: ['11:00', '15:00', '19:00', '22:45'],
    prices: { PREMIUM: 55000, RECLINER: 90000 },
  },
];

const WIKIMEDIA = 'https://upload.wikimedia.org/wikipedia/en';

// Real films in Indian cinemas around the end of December 2026. The ones with `upcoming` get no
// shows; their running time and certificate are placeholders, not announced values.
const MOVIES = [
  {
    title: 'Avengers: Doomsday',
    language: 'en',
    durationMinutes: 150,
    certification: 'UA 13+',
    releaseDate: '2026-12-17',
    posterUrl: `${WIKIMEDIA}/e/ee/Avengers_Doomsday_poster.jpg`,
    description:
      'Doctor Doom triggers the collapse of the multiverse, and the Avengers, the Fantastic Four and the X-Men unite to save their three universes. Directed by Anthony and Joe Russo.',
  },
  {
    title: 'Dune: Part Three',
    language: 'en',
    durationMinutes: 150,
    certification: 'UA 16+',
    releaseDate: '2026-12-18',
    posterUrl: `${WIKIMEDIA}/7/7b/Dune_Part_Three_poster.jpg`,
    description:
      'Paul Atreides, now Emperor of the Known Universe, faces the fallout of his rise to the throne. Denis Villeneuve ends his trilogy with Timothée Chalamet and Zendaya.',
  },
  {
    title: 'King',
    language: 'hi',
    durationMinutes: 197,
    certification: 'UA 16+',
    releaseDate: '2026-12-24',
    posterUrl: `${WIKIMEDIA}/f/fd/King_%28Hindi_film%29.jpg`,
    description:
      'A ruthless assassin trains a young woman who wants revenge for the deaths of her parents. Directed by Siddharth Anand, with Shah Rukh Khan and Suhana Khan.',
  },
  {
    title: 'Ramayana: Part 1',
    language: 'hi',
    durationMinutes: 195,
    certification: 'U',
    releaseDate: '2026-11-05',
    posterUrl: `${WIKIMEDIA}/4/48/Ramayana_Part_1_%28poster%29.jpg`,
    description:
      'The life of Prince Rama from childhood to his fourteen-year exile. Directed by Nitesh Tiwari, with Ranbir Kapoor, Sai Pallavi and Yash.',
  },
  {
    title: 'Jailer 2',
    language: 'ta',
    durationMinutes: 165,
    certification: 'UA 16+',
    releaseDate: '2026-10-15',
    posterUrl: `${WIKIMEDIA}/d/dc/Jailer_2_poster.jpg`,
    description:
      'Three months after the first film, the jailer goes after the larger network behind the idol smugglers. Directed by Nelson Dilipkumar, with Rajinikanth.',
  },
  {
    title: 'Dada',
    language: 'te',
    durationMinutes: 156,
    certification: 'UA',
    releaseDate: '2026-12-24',
    posterUrl: `${WIKIMEDIA}/0/0d/Dada_%282026_film%29_poster.jpg`,
    description:
      'In 1980s Mumbai, the feared Deva resurfaces to reclaim his territory and protect his family. Directed by Gopichand Malineni, with Nandamuri Balakrishna.',
  },
  {
    title: 'Athimanoharam',
    language: 'ml',
    durationMinutes: 179,
    certification: 'UA 16+',
    releaseDate: '2026-12-24',
    posterUrl: `${WIKIMEDIA}/1/14/Athimanoharam_Movie_Official_Poster.jpg`,
    description:
      'A police procedural and psychological thriller about Sub-Inspector T. S. Lovelajan. Directed by Tharun Moorthy, with Mohanlal and Meera Jasmine.',
  },
  {
    title: 'Anna From Mexico',
    language: 'kn',
    durationMinutes: 138,
    certification: 'UA 16+',
    releaseDate: '2026-12-24',
    description: 'An action comedy directed by Shankar Guru, with Daali Dhananjaya.',
  },
  {
    title: 'Golmaal 5',
    language: 'hi',
    durationMinutes: 150,
    certification: 'UA',
    releaseDate: '2027-01-08',
    posterUrl: `${WIKIMEDIA}/4/43/Golmaal_5_film_poster.jpg`,
    description:
      'The fifth Golmaal comedy from Rohit Shetty, with Ajay Devgn, Akshay Kumar and Arshad Warsi.',
    upcoming: true,
  },
  {
    title: 'Love & War',
    language: 'hi',
    durationMinutes: 150,
    certification: 'UA',
    releaseDate: '2027-01-21',
    posterUrl: `${WIKIMEDIA}/3/31/Love_%26_War_film_poster.jpg`,
    description:
      'Two air force pilots fall in love with the same woman. Directed by Sanjay Leela Bhansali, with Ranbir Kapoor, Alia Bhatt and Vicky Kaushal.',
    upcoming: true,
  },
  {
    title: 'Varanasi',
    language: 'te',
    durationMinutes: 150,
    certification: 'UA',
    releaseDate: '2027-04-07',
    posterUrl: `${WIKIMEDIA}/2/20/Varanasi_%282027_film%29_poster.jpg`,
    description:
      'An adventure across several timelines as an asteroid nears the city of Varanasi. Directed by S. S. Rajamouli, with Mahesh Babu and Priyanka Chopra.',
    upcoming: true,
  },
];

// Shown in every city; `regional` adds the city's own films.
const NATIONWIDE = ['Avengers: Doomsday', 'King', 'Dune: Part Three', 'Ramayana: Part 1'];

const CITIES = [
  {
    name: 'Mumbai',
    state: 'Maharashtra',
    regional: [],
    theatres: [
      { name: 'PVR ICON Phoenix Palladium', address: 'Senapati Bapat Marg, Lower Parel, Mumbai' },
      { name: 'INOX Megaplex Inorbit', address: 'Inorbit Mall, Link Road, Malad West, Mumbai' },
    ],
  },
  {
    name: 'New Delhi',
    state: 'Delhi',
    regional: [],
    theatres: [
      { name: 'PVR Select Citywalk', address: 'Select Citywalk Mall, Saket, New Delhi' },
      { name: "PVR Director's Cut", address: 'Ambience Mall, Vasant Kunj, New Delhi' },
    ],
  },
  {
    name: 'Bengaluru',
    state: 'Karnataka',
    regional: ['Anna From Mexico', 'Jailer 2'],
    theatres: [
      { name: 'PVR Nexus Koramangala', address: 'Nexus Mall, Hosur Road, Koramangala, Bengaluru' },
      { name: 'INOX Garuda Mall', address: 'Garuda Mall, Magrath Road, Ashok Nagar, Bengaluru' },
    ],
  },
  {
    name: 'Hyderabad',
    state: 'Telangana',
    regional: ['Dada'],
    theatres: [
      { name: 'AMB Cinemas', address: 'Sarath City Capital Mall, Gachibowli, Hyderabad' },
      { name: 'Prasads Multiplex', address: 'NTR Marg, Khairatabad, Hyderabad' },
    ],
  },
  {
    name: 'Chennai',
    state: 'Tamil Nadu',
    regional: ['Jailer 2'],
    theatres: [
      { name: 'PVR Sathyam Cinemas', address: 'Thiru Vi Ka Road, Royapettah, Chennai' },
      { name: 'PVR Palazzo', address: 'Nexus Vijaya Mall, Arcot Road, Vadapalani, Chennai' },
    ],
  },
  {
    name: 'Pune',
    state: 'Maharashtra',
    regional: [],
    theatres: [
      { name: 'PVR Phoenix Marketcity', address: 'Phoenix Marketcity, Viman Nagar, Pune' },
      { name: 'Cinépolis Westend', address: 'Westend Mall, Parihar Chowk, Aundh, Pune' },
    ],
  },
  {
    name: 'Kolkata',
    state: 'West Bengal',
    regional: [],
    theatres: [
      { name: 'INOX South City', address: 'South City Mall, Prince Anwar Shah Road, Kolkata' },
      { name: 'INOX Quest', address: 'Quest Mall, Syed Amir Ali Avenue, Park Circus, Kolkata' },
    ],
  },
  {
    name: 'Kochi',
    state: 'Kerala',
    regional: ['Athimanoharam', 'Jailer 2'],
    theatres: [{ name: 'PVR Lulu', address: 'Lulu Mall, Edappally, Kochi' }],
  },
];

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

  const movieIds = new Map(); // by title, only the ones that get shows
  for (const { upcoming, ...fields } of MOVIES) {
    const id = await findOrCreate(
      'movies',
      () => findId('SELECT id FROM movies WHERE lower(title) = lower(:title)', fields),
      () => moviesService.createMovie(createMovieBodySchema.parse(fields)),
      counts,
    );
    if (!upcoming) movieIds.set(fields.title, id);
  }

  // Cities share no screens, so they are seeded side by side; there must be fewer of them than
  // DB_POOL_MAX connections.
  await Promise.all(CITIES.map((city) => seedCity(city, { movieIds, counts, skipped })));

  console.log('Created:', counts);
  console.log('Shows skipped:', skipped);
}

async function seedCity(city, { movieIds, counts, skipped }) {
  const films = [...NATIONWIDE, ...city.regional].map((title) => movieIds.get(title));
  const cityId = await findOrCreate(
    'cities',
    () => findId('SELECT id FROM cities WHERE lower(name) = lower(:name)', city),
    () =>
      citiesService.createCity(createCityBodySchema.parse({ name: city.name, state: city.state })),
    counts,
  );

  for (const [theatreIndex, theatre] of city.theatres.entries()) {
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

    for (const [screenIndex, screen] of SCREENS.entries()) {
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
        for (const [slot, time] of screen.times.entries()) {
          // Each screen and day starts at another film, so every film moves through the day.
          const movieId = films[(theatreIndex + screenIndex * 2 + day + slot) % films.length];
          try {
            await showsService.createShow(
              createShowBodySchema.parse({
                movieId,
                screenId,
                localStart: `${isoDay(day)}T${time}`,
                prices: screen.prices,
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

try {
  await connectRedis(logger);
  await main();
} finally {
  await closeDatabase();
  await closeRedis();
}
