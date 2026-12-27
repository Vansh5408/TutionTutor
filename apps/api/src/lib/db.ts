import * as prismaModule from './prisma.js';

/**
 * Safely resolves read-replica Prisma client (or falls back to primary prisma,
 * including inside Vitest suites that mock only `{ prisma }`).
 */
export const prismaWrite = prismaModule.prisma;
export const prismaRead = prismaModule.prismaRead ?? prismaModule.prisma;

export async function disconnectAllDb(): Promise<void> {
  if (typeof prismaModule.disconnectPrisma === 'function') {
    await prismaModule.disconnectPrisma();
    return;
  }
  await prismaModule.prisma.$disconnect();
}
