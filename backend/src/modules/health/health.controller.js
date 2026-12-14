import { withTimeout } from '../../shared/utils/withTimeout.js';

const CHECK_TIMEOUT_MS = 2000;

/** Liveness: the process is up and the event loop responds. Never touches dependencies. */
export function live(req, res) {
  res.json({ data: { status: 'ok' } });
}

/**
 * Readiness: every dependency answers. Returns 503 if any fails, so a load balancer stops
 * routing here. Error details go to the log only.
 * @param {Record<string, () => Promise<void>>} checks
 */
export function makeReady(checks) {
  return async function ready(req, res) {
    const names = Object.keys(checks);
    const results = await Promise.allSettled(
      names.map((name) => withTimeout(checks[name](), CHECK_TIMEOUT_MS, `${name} check`)),
    );

    const report = {};
    results.forEach((result, index) => {
      const name = names[index];
      report[name] = result.status === 'fulfilled' ? 'ok' : 'fail';
      if (result.status === 'rejected') {
        req.log?.warn({ err: result.reason, check: name }, 'Readiness check failed');
      }
    });

    const healthy = Object.values(report).every((value) => value === 'ok');
    res.status(healthy ? 200 : 503).json({
      data: { status: healthy ? 'ok' : 'unavailable', checks: report },
    });
  };
}
