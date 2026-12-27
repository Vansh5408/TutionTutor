import { PrismaClient } from '@prisma/client';
import { env } from '../config/env.js';

function withPoolParameters(rawUrl: string): string {
  if (!env.DB_POOL_LIMIT || !rawUrl.startsWith('postgres')) {
    return rawUrl;
  }
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('connection_limit')) {
      parsed.searchParams.set('connection_limit', String(env.DB_POOL_LIMIT));
    }
    return parsed.toString();
  } catch {
    return rawUrl;
  }
}

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
  prismaRead?: PrismaClient;
};

const primaryUrl = withPoolParameters(env.DATABASE_URL);

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasources: { db: { url: primaryUrl } },
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

const replicaUrl = (env.READ_REPLICA_URL ?? '').trim();

export const prismaRead: PrismaClient =
  replicaUrl && replicaUrl !== env.DATABASE_URL
    ? (globalForPrisma.prismaRead ??
      new PrismaClient({
        datasources: { db: { url: withPoolParameters(replicaUrl) } },
        log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
      }))
    : prisma;

if (env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
  if (prismaRead !== prisma) {
    globalForPrisma.prismaRead = prismaRead;
  }
}

export async function disconnectPrisma(): Promise<void> {
  await prisma.$disconnect();
  if (prismaRead !== prisma) {
    await prismaRead.$disconnect();
  }
}
