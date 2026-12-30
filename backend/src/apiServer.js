// HTTP API process entry point.
import { createServer } from 'node:http';
import { env } from './config/env.js';
import { logger } from './config/logger.js';
import { checkDatabase, closeDatabase, getPoolStats } from './config/database.js';
import { closeRedis, connectRedis, pingRedis, redisCache, redisQueue } from './config/redis.js';
import { createApp } from './app.js';
import { startHealthMonitor } from './modules/monitoring/healthMonitor.js';
import { closeQueues } from './shared/queue/queues.js';
import { startAlertEmails } from './shared/alerts/alerts.js';
import { registerGracefulShutdown } from './shared/utils/gracefulShutdown.js';
import { startPoolMonitor } from './shared/utils/poolMonitor.js';
import { startSocketServer } from './sockets/socketServer.js';

async function main() {
  await connectRedis(logger);

  const app = createApp({
    logger,
    corsOrigins: env.CORS_ORIGINS,
    readinessChecks: {
      database: checkDatabase,
      redisCache: () => pingRedis(redisCache),
      redisQueue: () => pingRedis(redisQueue),
    },
  });

  const server = createServer(app);
  // Must exceed the host load balancer's idle timeout to avoid dropped keep-alive requests.
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  const sockets = startSocketServer({ httpServer: server, logger });

  const alertEmails = startAlertEmails({ logger, service: 'api' });
  startPoolMonitor({ logger, getStats: getPoolStats });
  const stopHealthMonitor = startHealthMonitor({ logger });

  registerGracefulShutdown({
    logger,
    timeoutMs: env.SHUTDOWN_TIMEOUT_MS,
    steps: [
      { name: 'monitoring', run: stopHealthMonitor },
      {
        // Stop accepting connections, then drop the open sockets (they would keep the server open
        // for ever; the clients reconnect elsewhere) and wait for in-flight requests to finish.
        name: 'http',
        run: () =>
          new Promise((resolve, reject) => {
            server.close((error) => (error ? reject(error) : resolve()));
            server.closeIdleConnections();
            sockets.close();
          }),
      },
      { name: 'queues', run: closeQueues },
      { name: 'database', run: closeDatabase },
      { name: 'redis', run: closeRedis },
      { name: 'alerts', run: alertEmails.close },
    ],
  });

  server.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API listening');
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, 'API failed to start');
  process.exit(1);
});
