import cluster from 'node:cluster';
import os from 'node:os';
import { env } from './config/env.js';
import { disconnectAllDb } from './lib/db.js';
import { closeRedisClients } from './lib/redis.js';
import { startApiServer } from './bootstrap.js';

function resolveWorkerCount(): number {
  if (env.CLUSTER_WORKERS > 0) {
    return env.CLUSTER_WORKERS;
  }
  const cpus =
    typeof os.availableParallelism === 'function'
      ? os.availableParallelism()
      : os.cpus().length;
  return Math.max(1, cpus);
}

if (cluster.isPrimary) {
  const workerCount = resolveWorkerCount();
  let shuttingDown = false;
  let workerSeq = 0;

  console.info(
    `[cluster] Primary pid=${process.pid} spawning ${workerCount} API workers on port ${env.PORT}...`,
  );

  const forkWorker = (id: number) => {
    cluster.fork({
      ...process.env,
      TUTORPULSE_CLUSTER_WORKER: '1',
      TUTORPULSE_CLUSTER_WORKER_ID: String(id),
    });
  };

  for (let i = 1; i <= workerCount; i++) {
    workerSeq = i;
    forkWorker(i);
  }

  cluster.on('exit', (worker, code, signal) => {
    if (shuttingDown) return;
    console.warn(
      `[cluster] Worker pid=${worker.process.pid} exited (code=${code}, signal=${signal}); restarting...`,
    );
    const nextId = ++workerSeq;
    const timer = setTimeout(() => {
      if (!shuttingDown) forkWorker(nextId);
    }, 250);
    timer.unref();
  });

  const shutdownPrimary = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[cluster] Primary received ${signal}; shutting down workers...`);
    for (const id of Object.keys(cluster.workers ?? {})) {
      cluster.workers?.[id]?.kill(signal);
    }
    const forceTimer = setTimeout(() => {
      process.exit(0);
    }, 8000);
    forceTimer.unref();

    const checkInterval = setInterval(() => {
      if (Object.keys(cluster.workers ?? {}).length === 0) {
        clearInterval(checkInterval);
        clearTimeout(forceTimer);
        process.exit(0);
      }
    }, 100);
    checkInterval.unref();
  };

  process.on('SIGINT', () => shutdownPrimary('SIGINT'));
  process.on('SIGTERM', () => shutdownPrimary('SIGTERM'));
} else {
  startApiServer().catch(async (err) => {
    console.error(`Cluster worker pid=${process.pid} failed to start:`, err);
    await closeRedisClients();
    await disconnectAllDb();
    process.exit(1);
  });
}
