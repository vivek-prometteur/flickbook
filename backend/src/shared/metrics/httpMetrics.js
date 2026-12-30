// Request counts, errors and latency of this process, per minute for the last 15 minutes, in memory
// (S12-05; spec §4.5). Durations go into fixed ranges, so memory stays small at any traffic.
const KEEP_MINUTES = 15;
// Upper ends in ms; a percentile is the upper end of its range. Longer counts as the last one.
const RANGES_MS = [25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];
// Unknown paths can be anything; past this many different ones a minute they are counted together.
const MAX_ROUTES = 200;
const OTHER = 'other';

/** @type {Map<number, { conflicts: Map<string, number>, routes: Map<string, Counter> }>} */
const minutes = new Map();

/** @typedef {{ requests: number, serverErrors: number, ranges: number[] }} Counter */
const newCounter = () => ({
  requests: 0,
  serverErrors: 0,
  ranges: Array(RANGES_MS.length).fill(0),
});

const currentMinute = () => Math.floor(Date.now() / 60000);

function bucketNow() {
  const minute = currentMinute();
  let bucket = minutes.get(minute);
  if (!bucket) {
    bucket = { conflicts: new Map(), routes: new Map() };
    minutes.set(minute, bucket);
    for (const key of minutes.keys()) if (key <= minute - KEEP_MINUTES) minutes.delete(key);
  }
  return bucket;
}

/** "GET /api/v1/shows/:id/seats": ids are replaced, so one endpoint is one line. */
function routeOf(req) {
  if (!req.route) return OTHER;
  const [path] = req.originalUrl.split('?');
  const pattern = path
    .split('/')
    .map((part) => (/^([a-z-]{0,20}|v1)$/.test(part) ? part : ':id'))
    .join('/');
  return `${req.method} ${pattern}`;
}

/** Express middleware: measures every request that passes through it. */
export function measureRequests(req, res, next) {
  const startedAt = performance.now();
  res.once('close', () => {
    const bucket = bucketNow();
    let route = routeOf(req);
    if (!bucket.routes.has(route) && bucket.routes.size >= MAX_ROUTES) route = OTHER;
    const counter = bucket.routes.get(route) ?? newCounter();
    bucket.routes.set(route, counter);

    const durationMs = performance.now() - startedAt;
    const range = RANGES_MS.findIndex((end) => durationMs <= end);
    counter.requests += 1;
    counter.ranges[range === -1 ? RANGES_MS.length - 1 : range] += 1;
    if (res.statusCode >= 500) counter.serverErrors += 1;
    // Set by the error handler: which rule refused the request (SEATS_UNAVAILABLE, …).
    const conflict = res.locals.conflictCode;
    if (conflict) bucket.conflicts.set(conflict, (bucket.conflicts.get(conflict) ?? 0) + 1);
  });
  next();
}

function merge(target, counter) {
  target.requests += counter.requests;
  target.serverErrors += counter.serverErrors;
  counter.ranges.forEach((n, i) => {
    target.ranges[i] += n;
  });
  return target;
}

function percentile({ requests, ranges }, share) {
  if (requests === 0) return null;
  let seen = 0;
  return RANGES_MS[ranges.findIndex((n) => (seen += n) >= requests * share)];
}

const describe = (counter) => ({
  requests: counter.requests,
  serverErrors: counter.serverErrors,
  p50Ms: percentile(counter, 0.5),
  p95Ms: percentile(counter, 0.95),
  p99Ms: percentile(counter, 0.99),
});

/**
 * What this process has answered in the last `lastMinutes` minutes, the running one included.
 * @param {number} [lastMinutes] at most 15
 */
export function getHttpMetrics(lastMinutes = KEEP_MINUTES) {
  const from = currentMinute() - lastMinutes;
  const total = newCounter();
  const routes = new Map();
  const conflicts = {};
  for (const [minute, bucket] of minutes) {
    if (minute <= from) continue;
    for (const [route, counter] of bucket.routes) {
      merge(total, counter);
      routes.set(route, merge(routes.get(route) ?? newCounter(), counter));
    }
    for (const [code, n] of bucket.conflicts) conflicts[code] = (conflicts[code] ?? 0) + n;
  }
  return {
    minutes: lastMinutes,
    ...describe(total),
    conflicts,
    routes: [...routes]
      .map(([route, counter]) => ({ route, ...describe(counter) }))
      .sort((a, b) => b.requests - a.requests),
  };
}
