import Fastify from 'fastify';
import { Prisma } from '@prisma/client';
import type { PublicHealthResponse } from '@tutorpulse/shared';
import { appCache } from './lib/cache.js';
import {
  CircuitOpenError,
  RequestTimeoutError,
  resilience,
} from './lib/resilience.js';
import { registerResiliencePlugins } from './plugins/resilience.js';
import { registerSecurityPlugins } from './plugins/security.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { teacherRoutes } from './modules/teachers/teachers.routes.js';
import { bookingRoutes } from './modules/bookings/bookings.routes.js';
import { walletRoutes } from './modules/wallet/wallet.routes.js';
import { favoriteRoutes } from './modules/favorites/favorites.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { webhookRoutes } from './modules/webhooks/webhooks.routes.js';

export async function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    bodyLimit: 6 * 1024 * 1024,
    trustProxy: true,
  });

  await registerResiliencePlugins(app);
  await registerSecurityPlugins(app);

  app.get(
    '/health',
    { config: { rateLimit: false } },
    async (_request, reply) => {
      reply.header('Cache-Control', 'no-store');
      return {
        status: 'ok',
        service: 'tutorpulse-api',
        timestamp: new Date().toISOString(),
      };
    },
  );

  app.get(
    '/api/v1/health',
    { config: { rateLimit: false } },
    async (_request, reply) => {
      const resSnap = resilience.getSnapshot();
      const cacheStats = appCache.getStats();
      const rawWorkerId = process.env.TUTORPULSE_CLUSTER_WORKER_ID;
      const clusterWorkerId = rawWorkerId ? Number(rawWorkerId) : null;

      const payload: PublicHealthResponse = {
        status: resSnap.isDegraded ? 'degraded' : 'ok',
        service: 'tutorpulse-api',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Number(process.uptime().toFixed(2)),
        workerPid: process.pid,
        clusterWorkerId: Number.isFinite(clusterWorkerId) ? clusterWorkerId : null,
        latencyMs: {
          p50: resSnap.latency.p50,
          p95: resSnap.latency.p95,
          p99: resSnap.latency.p99,
          maxMs: resSnap.latency.maxMs,
          avgMs: resSnap.latency.avgMs,
          sampleCount: resSnap.latency.sampleCount,
        },
        metrics: {
          p50: resSnap.latency.p50,
          p95: resSnap.latency.p95,
          p99: resSnap.latency.p99,
          maxMs: resSnap.latency.maxMs,
          cacheHitRate: cacheStats.cacheHitRate,
          inFlight: resSnap.resilience.inFlight,
          shedCount: resSnap.resilience.shedCount,
          eventLoopLagMs: resSnap.resilience.eventLoopLagMs,
          circuitState: resSnap.resilience.circuitState,
          totalRequests: resSnap.latency.totalRequests,
          errorCount: resSnap.latency.errorCount,
          timeoutCount: resSnap.latency.timeoutCount,
        },
      };

      reply.header('Cache-Control', 'no-store');
      return reply.send(payload);
    },
  );

  await app.register(authRoutes);
  await app.register(teacherRoutes);
  await app.register(bookingRoutes);
  await app.register(walletRoutes);
  await app.register(favoriteRoutes);
  await app.register(adminRoutes);
  await app.register(webhookRoutes);

  app.setErrorHandler((error, _request, reply) => {
    if (error instanceof CircuitOpenError) {
      reply.header('Retry-After', String(error.retryAfterSeconds));
      return reply.code(503).send({
        code: error.code,
        message: error.message,
        retryAfterSeconds: error.retryAfterSeconds,
      });
    }

    if (error instanceof RequestTimeoutError) {
      return reply.code(504).send({
        code: error.code,
        message: error.message,
      });
    }

    if (error instanceof Prisma.PrismaClientKnownRequestError) {
      if (error.code === 'P2002') {
        return reply.code(409).send({
          code: 'DUPLICATE_RESOURCE',
          message: 'A conflicting record already exists.',
        });
      }
      if (error.code === 'P2025') {
        return reply.code(404).send({
          code: 'NOT_FOUND',
          message: 'Requested record was not found.',
        });
      }
      if (error.code === 'P2003') {
        return reply.code(400).send({
          code: 'INVALID_REFERENCE',
          message: 'Referenced record does not exist.',
        });
      }
    }

    const errObj = error as { statusCode?: number; code?: string; message?: string };
    const status = errObj?.statusCode ?? 500;
    const message =
      status >= 500 && process.env.NODE_ENV === 'production'
        ? 'Internal server error'
        : (errObj?.message ?? 'Internal server error');

    return reply.code(status).send({
      code: errObj?.code ?? 'INTERNAL_ERROR',
      message,
    });
  });

  return app;
}
