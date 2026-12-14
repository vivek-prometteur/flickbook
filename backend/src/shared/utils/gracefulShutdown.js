/**
 * Runs cleanup steps once on SIGTERM/SIGINT, in order, then exits.
 * If cleanup takes longer than timeoutMs the process exits with code 1 anyway, so a stuck
 * connection cannot block a deploy.
 * @param {object} params
 * @param {import('pino').Logger} params.logger
 * @param {number} params.timeoutMs
 * @param {Array<{ name: string, run: () => Promise<void> | void }>} params.steps
 */
export function registerGracefulShutdown({ logger, timeoutMs, steps }) {
  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutdown started');

    const forceExit = setTimeout(() => {
      logger.error({ timeoutMs }, 'Shutdown timed out; forcing exit');
      process.exit(1);
    }, timeoutMs);
    forceExit.unref();

    let exitCode = 0;
    for (const step of steps) {
      try {
        await step.run();
        logger.info({ step: step.name }, 'Shutdown step done');
      } catch (error) {
        exitCode = 1;
        logger.error({ err: error, step: step.name }, 'Shutdown step failed');
      }
    }

    logger.info({ exitCode }, 'Shutdown complete');
    logger.flush?.();
    process.exit(exitCode);
  }

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  return shutdown;
}
