import { env } from './config/env.js';
import { disconnectAllDb } from './lib/db.js';
import { backgroundJobQueue } from './lib/job-queue.js';
import { closeRedisClients } from './lib/redis.js';
import { buildApp } from './app.js';
import { attachSocketGateway } from './realtime/socket.js';

export async function startApiServer(): Promise<void> {
  const app = await buildApp();
  const io = attachSocketGateway(app.server);

  // Align Node HTTP keep-alive slightly above reverse proxy (Nginx) 60s defaults
  app.server.keepAliveTimeout = 65_000;
  app.server.headersTimeout = 66_000;

  await app.listen({ port: env.PORT, host: '0.0.0.0', backlog: 2048 });
  app.log.info(
    `TutorPulse API (pid=${process.pid}) listening on http://localhost:${env.PORT}`,
  );

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    await app.close();
    await backgroundJobQueue.drain(3000);
    await new Promise<void>((resolve) => {
      io.close(() => resolve());
    });
    await closeRedisClients();
    await disconnectAllDb();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
