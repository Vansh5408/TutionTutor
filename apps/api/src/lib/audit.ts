import type { Prisma, PrismaClient } from '@prisma/client';
import { prismaWrite } from './db.js';
import { backgroundJobQueue } from './job-queue.js';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface AuditInput {
  actorId?: string | null;
  actorRole: string;
  action: string;
  targetType: string;
  targetId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

export async function writeAuditLog(db: DbClient, input: AuditInput): Promise<void> {
  await db.auditLog.create({
    data: {
      actorId: input.actorId ?? null,
      actorRole: input.actorRole,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      ipAddress: input.ipAddress ?? null,
      userAgent: input.userAgent ?? null,
      metadata: (input.metadata ?? {}) as Prisma.InputJsonValue,
    },
  });
}

/**
 * Non-blocking audit log dispatch via BackgroundJobQueue for non-transactional events.
 */
export function enqueueAuditLog(input: AuditInput): boolean {
  return backgroundJobQueue.enqueue(`audit:${input.action}`, async () => {
    if (typeof prismaWrite?.auditLog?.create !== 'function') return;
    await writeAuditLog(prismaWrite, input);
  });
}
