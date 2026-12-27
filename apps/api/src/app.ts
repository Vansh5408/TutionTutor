import Fastify from 'fastify';
import { registerSecurityPlugins } from './plugins/security.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { teacherRoutes } from './modules/teachers/teachers.routes.js';
import { bookingRoutes } from './modules/bookings/bookings.routes.js';
import { walletRoutes } from './modules/wallet/wallet.routes.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import { webhookRoutes } from './modules/webhooks/webhooks.routes.js';

export async function buildApp() {
  const app = Fastify({
    logger: process.env.NODE_ENV !== 'test',
    bodyLimit: 6 * 1024 * 1024,
  });

  await registerSecurityPlugins(app);

  app.get('/health', async () => ({
    status: 'ok',
    service: 'tutorpulse-api',
    timestamp: new Date().toISOString(),
  }));

  await app.register(authRoutes);
  await app.register(teacherRoutes);
  await app.register(bookingRoutes);
  await app.register(walletRoutes);
  await app.register(adminRoutes);
  await app.register(webhookRoutes);

  app.setErrorHandler((error, _request, reply) => {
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
