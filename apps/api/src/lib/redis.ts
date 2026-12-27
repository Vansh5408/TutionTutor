import { Redis, type RedisOptions } from 'ioredis';
import { env } from '../config/env.js';

const managedClients = new Set<Redis>();
let sharedClient: Redis | null | undefined;
let lastErrorLogAt = 0;

function logRedisWarning(label: string, err: unknown): void {
  const now = Date.now();
  if (now - lastErrorLogAt < 5000) return;
  lastErrorLogAt = now;
  const message = err instanceof Error ? err.message : String(err);
  if (env.NODE_ENV !== 'test') {
    console.warn(`[redis:${label}] unavailable (${message}); falling back to L1 memory.`);
  }
}

export function createRedisClient(
  label: string,
  options?: { url?: string; overrides?: Partial<RedisOptions> },
): Redis | null {
  const redisUrl = (options?.url ?? env.REDIS_URL ?? '').trim();
  if (!redisUrl) return null;

  const client = new Redis(redisUrl, {
    maxRetriesPerRequest: 1,
    enableOfflineQueue: false,
    connectTimeout: 1000,
    lazyConnect: false,
    retryStrategy(times) {
      return Math.min(times * 250, 5000);
    },
    ...options?.overrides,
  });

  client.on('error', (err) => {
    logRedisWarning(label, err);
  });

  managedClients.add(client);
  return client;
}

export function getRedisClient(): Redis | null {
  if (sharedClient !== undefined) {
    return sharedClient;
  }
  sharedClient = createRedisClient('shared');
  return sharedClient;
}

export function isRedisReady(client: Redis | null = sharedClient ?? null): boolean {
  return Boolean(client && client.status === 'ready');
}

export async function closeRedisClients(): Promise<void> {
  const clients = [...managedClients];
  managedClients.clear();
  sharedClient = undefined;

  await Promise.allSettled(
    clients.map(async (client) => {
      try {
        if (client.status === 'end') return;
        await Promise.race([
          client.quit(),
          new Promise<void>((resolve) => {
            const timer = setTimeout(() => {
              client.disconnect();
              resolve();
            }, 500);
            timer.unref();
          }),
        ]);
      } catch {
        client.disconnect();
      }
    }),
  );
}
