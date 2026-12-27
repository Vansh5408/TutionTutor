import compress from '@fastify/compress';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { RequestTimeoutError, resilience } from '../lib/resilience.js';

declare module 'fastify' {
  interface FastifyRequest {
    resilienceSlotAcquired?: boolean;
    resilienceStartNs?: bigint;
    resilienceTimeoutHandle?: NodeJS.Timeout;
    resilienceTimedOut?: boolean;
    timeoutSignal?: AbortSignal;
  }
}

const SHED_EXEMPT_PATHS = new Set([
  '/health',
  '/api/v1/health',
  '/api/v1/admin/system-health',
]);

function getPathname(request: FastifyRequest): string {
  const idx = request.url.indexOf('?');
  return idx === -1 ? request.url : request.url.slice(0, idx);
}

export async function registerResiliencePlugins(app: FastifyInstance): Promise<void> {
  resilience.eventLoopMonitor.start();

  await app.register(compress, {
    global: true,
    threshold: 256,
    encodings: ['br', 'gzip', 'deflate'],
  });

  app.addHook('onRequest', async (request, reply) => {
    request.resilienceStartNs = process.hrtime.bigint();
    const pathname = getPathname(request);

    if (!SHED_EXEMPT_PATHS.has(pathname)) {
      const slot = resilience.tryAcquireSlot();
      if (!slot.allowed) {
        reply.header('Retry-After', String(slot.retryAfterSeconds));
        reply.header('Cache-Control', 'no-store');
        reply.header('X-Shed-Reason', slot.reason);
        return reply.code(503).send({
          code: 'SERVER_OVERLOADED',
          reason: slot.reason,
          message: 'Server is experiencing heavy load. Please retry shortly.',
          retryAfterSeconds: slot.retryAfterSeconds,
        });
      }
      request.resilienceSlotAcquired = true;
    }

    const budgetMs = resilience.getBudgetMs();
    const controller = new AbortController();
    request.timeoutSignal = controller.signal;

    const timer = setTimeout(() => {
      request.resilienceTimedOut = true;
      controller.abort(new RequestTimeoutError(budgetMs));
      if (!reply.sent && !reply.raw.headersSent) {
        try {
          void reply.code(504).send({
            code: 'REQUEST_TIMEOUT',
            message: `Request exceeded ${budgetMs}ms latency budget.`,
            budgetMs,
          });
        } catch {
          // Reply may already be transitioning
        }
      }
    }, budgetMs);
    timer.unref();
    request.resilienceTimeoutHandle = timer;
  });

  app.addHook('onSend', async (request, reply, payload) => {
    if (request.resilienceTimeoutHandle) {
      clearTimeout(request.resilienceTimeoutHandle);
      request.resilienceTimeoutHandle = undefined;
    }

    if (request.resilienceStartNs !== undefined) {
      const durationMs =
        Number(process.hrtime.bigint() - request.resilienceStartNs) / 1_000_000;
      reply.header('X-Response-Time-Ms', durationMs.toFixed(2));
    }

    if (!reply.hasHeader('Cache-Control')) {
      reply.header('Cache-Control', 'private, no-store');
    }

    return payload;
  });

  app.addHook('onError', async (request) => {
    if (request.resilienceTimeoutHandle) {
      clearTimeout(request.resilienceTimeoutHandle);
      request.resilienceTimeoutHandle = undefined;
    }
    if (request.resilienceSlotAcquired) {
      request.resilienceSlotAcquired = false;
      resilience.releaseSlot();
    }
  });

  app.addHook('onResponse', async (request, reply) => {
    if (request.resilienceTimeoutHandle) {
      clearTimeout(request.resilienceTimeoutHandle);
      request.resilienceTimeoutHandle = undefined;
    }
    if (request.resilienceSlotAcquired) {
      request.resilienceSlotAcquired = false;
      resilience.releaseSlot();
    }

    if (request.resilienceStartNs !== undefined) {
      const durationMs =
        Number(process.hrtime.bigint() - request.resilienceStartNs) / 1_000_000;
      resilience.telemetry.record(
        durationMs,
        reply.statusCode,
        resilience.getBudgetMs(),
        { timedOut: Boolean(request.resilienceTimedOut) },
      );
    }
  });

  app.addHook('onClose', async () => {
    resilience.eventLoopMonitor.stop();
  });
}
