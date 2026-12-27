import { env } from './config/env.js';
import { prisma } from './lib/prisma.js';
import { buildApp } from './app.js';
import { attachSocketGateway } from './realtime/socket.js';

async function main() {
  const app = await buildApp();
  attachSocketGateway(app.server);

  await app.listen({ port: env.PORT, host: '0.0.0.0' });
  app.log.info(`TutorPulse API listening on http://localhost:${env.PORT}`);

  const shutdown = async () => {
    await app.close();
    await prisma.$disconnect();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch(async (err) => {
  console.error('Failed to start TutorPulse API:', err);
  await prisma.$disconnect();
  process.exit(1);
});
