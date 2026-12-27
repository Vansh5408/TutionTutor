import type { Prisma } from '@prisma/client';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../lib/prisma.js';

export async function runWithIdempotency<T>(
  request: FastifyRequest,
  reply: FastifyReply,
  userId: string,
  endpoint: string,
  work: () => Promise<{ statusCode: number; body: T }>,
): Promise<T | void> {
  const rawKey = request.headers['idempotency-key'];
  const key = Array.isArray(rawKey) ? rawKey[0]?.trim() : rawKey?.trim();

  if (!key) {
    const result = await work();
    return reply.code(result.statusCode).send(result.body);
  }

  if (key.length < 8 || key.length > 128) {
    return reply.code(400).send({
      code: 'INVALID_IDEMPOTENCY_KEY',
      message: 'Idempotency-Key must be between 8 and 128 characters.',
    });
  }

  const existing = await prisma.idempotencyRecord.findUnique({
    where: { key },
  });

  if (existing && existing.expiresAt > new Date()) {
    if (existing.userId !== userId || existing.endpoint !== endpoint) {
      return reply.code(409).send({
        code: 'IDEMPOTENCY_CONFLICT',
        message: 'Idempotency-Key was already used for a different request.',
      });
    }
    return reply.code(existing.statusCode).send(existing.responseBody as T);
  }

  const result = await work();

  if (result.statusCode >= 200 && result.statusCode < 500) {
    await prisma.idempotencyRecord.upsert({
      where: { key },
      update: {
        statusCode: result.statusCode,
        responseBody: result.body as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
      create: {
        key,
        userId,
        endpoint,
        statusCode: result.statusCode,
        responseBody: result.body as Prisma.InputJsonValue,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      },
    });
  }

  return reply.code(result.statusCode).send(result.body);
}
