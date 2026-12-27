import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/auth.js';

export async function walletRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/api/v1/wallet',
    { preHandler: requireAuth },
    async (request, reply) => {
      const userId = request.authUser!.id;
      const wallet = await prisma.wallet.upsert({
        where: { userId },
        update: {},
        create: { userId, currency: 'INR' },
        include: {
          ledgerEntries: {
            orderBy: { createdAt: 'desc' },
            take: 50,
          },
        },
      });
      return reply.send({ wallet });
    },
  );

  app.post(
    '/api/v1/wallet/sandbox-topup',
    { preHandler: requireAuth },
    async (request, reply) => {
      const schema = z.object({
        amountMinor: z.number().int().min(1000).max(5000000),
      });
      const parsed = schema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Enter a valid sandbox top-up amount.',
        });
      }

      const userId = request.authUser!.id;
      const wallet = await prisma.$transaction(async (tx) => {
        const w = await tx.wallet.upsert({
          where: { userId },
          update: { availableMinor: { increment: parsed.data.amountMinor } },
          create: {
            userId,
            currency: 'INR',
            availableMinor: parsed.data.amountMinor,
          },
        });
        await tx.ledgerEntry.create({
          data: {
            walletId: w.id,
            entryType: 'WALLET_TOPUP',
            direction: 'CREDIT',
            amountMinor: parsed.data.amountMinor,
            currency: w.currency,
            description: 'Sandbox test wallet top-up',
          },
        });
        return w;
      });

      return reply.send({ wallet });
    },
  );

  app.get(
    '/api/v1/notifications',
    { preHandler: requireAuth },
    async (request, reply) => {
      const userId = request.authUser!.id;
      const [notifications, unreadCount] = await Promise.all([
        prisma.notification.findMany({
          where: { userId },
          orderBy: { createdAt: 'desc' },
          take: 30,
        }),
        prisma.notification.count({
          where: { userId, isRead: false },
        }),
      ]);
      return reply.send({ notifications, unreadCount });
    },
  );

  app.patch(
    '/api/v1/notifications/read-all',
    { preHandler: requireAuth },
    async (request, reply) => {
      const result = await prisma.notification.updateMany({
        where: { userId: request.authUser!.id, isRead: false },
        data: { isRead: true },
      });
      return reply.send({
        ok: true,
        updatedCount: result.count,
        unreadCount: 0,
      });
    },
  );

  app.patch(
    '/api/v1/notifications/:id/read',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      await prisma.notification.updateMany({
        where: { id, userId: request.authUser!.id },
        data: { isRead: true },
      });
      const unreadCount = await prisma.notification.count({
        where: { userId: request.authUser!.id, isRead: false },
      });
      return reply.send({ ok: true, unreadCount });
    },
  );
}
