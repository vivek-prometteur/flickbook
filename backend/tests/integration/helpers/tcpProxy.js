// A TCP proxy that a test can switch off and on, to simulate a server going away and coming back
// (S6-06: the queue Redis) without touching the real service other tests and developers use.
import net from 'node:net';

/** A port that was free a moment ago (listen on 0, read it, close). */
export async function freePort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/**
 * Forwards 127.0.0.1:listenPort to targetHost:targetPort while started. stop() closes the
 * listener and cuts every open connection, so clients see the server vanish (connection reset,
 * then connection refused) until start() listens again on the same port.
 * @param {{ listenPort: number, targetHost: string, targetPort: number }} options
 */
export function createTcpProxy({ listenPort, targetHost, targetPort }) {
  const sockets = new Set();
  let server = null;

  function pipe(client) {
    const upstream = net.connect(targetPort, targetHost);
    sockets.add(client);
    sockets.add(upstream);
    const cut = () => {
      client.destroy();
      upstream.destroy();
      sockets.delete(client);
      sockets.delete(upstream);
    };
    for (const socket of [client, upstream]) {
      socket.on('error', cut);
      socket.on('close', cut);
    }
    client.pipe(upstream);
    upstream.pipe(client);
  }

  return {
    async start() {
      if (server) return;
      const next = net.createServer(pipe);
      await new Promise((resolve, reject) => {
        next.once('error', reject);
        next.listen(listenPort, '127.0.0.1', resolve);
      });
      server = next;
    },
    async stop() {
      if (!server) return;
      const current = server;
      server = null;
      for (const socket of sockets) socket.destroy();
      sockets.clear();
      await new Promise((resolve) => current.close(resolve));
    },
  };
}
