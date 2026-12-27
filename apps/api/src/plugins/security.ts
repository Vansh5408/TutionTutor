import type { FastifyInstance } from 'fastify';
import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import helmet from '@fastify/helmet';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import { allowedCorsOrigins, env } from '../config/env.js';
import { getRedisClient } from '../lib/redis.js';
import { csrfGuard } from '../middleware/auth.js';
import { MAX_KYC_FILE_BYTES } from '../lib/upload.js';

export async function registerSecurityPlugins(app: FastifyInstance): Promise<void> {
  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        connectSrc: ["'self'", ...allowedCorsOrigins],
        frameAncestors: ["'none'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    hsts: env.NODE_ENV === 'production',
  });

  await app.register(cors, {
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (allowedCorsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-csrf-token', 'Idempotency-Key'],
  });

  await app.register(cookie, {
    secret: env.COOKIE_SECRET,
    parseOptions: {},
  });

  await app.register(multipart, {
    limits: {
      fileSize: MAX_KYC_FILE_BYTES,
      files: 1,
    },
  });

  const redis = getRedisClient();

  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_MAX,
    timeWindow: '1 minute',
    skipOnError: true,
    ...(redis ? { redis, nameSpace: 'tp:rl:' } : {}),
    allowList: (request) => {
      const path = request.url.split('?')[0];
      return path === '/health' || path === '/api/v1/health';
    },
    errorResponseBuilder: (_req, context) => ({
      code: 'RATE_LIMIT_EXCEEDED',
      message: `Too many requests. Retry after ${Math.ceil(context.ttl / 1000)} seconds.`,
    }),
  });

  app.addHook('preHandler', csrfGuard);
}
