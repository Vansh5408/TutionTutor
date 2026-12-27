import type { FastifyInstance } from 'fastify';
import { prisma } from '../../lib/prisma.js';
import { requireAuth } from '../../middleware/auth.js';

export async function favoriteRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/api/v1/favorites',
    { preHandler: requireAuth },
    async (request, reply) => {
      const favorites = await prisma.favoriteTeacher.findMany({
        where: {
          userId: request.authUser!.id,
          teacher: {
            kycStatus: 'APPROVED',
            user: { status: 'ACTIVE' },
          },
        },
        orderBy: { createdAt: 'desc' },
        include: {
          teacher: {
            include: {
              user: { select: { id: true, name: true, avatarUrl: true } },
              subjects: { include: { subject: true } },
            },
          },
        },
      });

      return reply.send({
        favorites,
        teacherIds: favorites.map((f) => f.teacherId),
      });
    },
  );

  app.post(
    '/api/v1/favorites/:teacherId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { teacherId } = request.params as { teacherId: string };
      const teacher = await prisma.teacherProfile.findUnique({
        where: { id: teacherId },
        include: { user: { select: { status: true } } },
      });

      if (
        !teacher ||
        teacher.kycStatus !== 'APPROVED' ||
        teacher.user.status !== 'ACTIVE'
      ) {
        return reply.code(404).send({
          code: 'TEACHER_NOT_FOUND',
          message: 'Verified teacher profile not found.',
        });
      }

      const favorite = await prisma.favoriteTeacher.upsert({
        where: {
          userId_teacherId: {
            userId: request.authUser!.id,
            teacherId,
          },
        },
        update: {},
        create: {
          userId: request.authUser!.id,
          teacherId,
        },
        include: {
          teacher: {
            include: {
              user: { select: { id: true, name: true, avatarUrl: true } },
              subjects: { include: { subject: true } },
            },
          },
        },
      });

      return reply.code(201).send({ favorite, favorited: true });
    },
  );

  app.delete(
    '/api/v1/favorites/:teacherId',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { teacherId } = request.params as { teacherId: string };
      await prisma.favoriteTeacher.deleteMany({
        where: {
          userId: request.authUser!.id,
          teacherId,
        },
      });

      return reply.send({ ok: true, favorited: false });
    },
  );
}
