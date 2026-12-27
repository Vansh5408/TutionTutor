import { disconnectAllDb } from './lib/db.js';
import { closeRedisClients } from './lib/redis.js';
import { startApiServer } from './bootstrap.js';

startApiServer().catch(async (err) => {
  console.error('Failed to start TutorPulse API:', err);
  await closeRedisClients();
  await disconnectAllDb();
  process.exit(1);
});
