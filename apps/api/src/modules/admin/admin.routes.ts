import fs from 'node:fs';
import os from 'node:os';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  adminBookingOverrideSchema,
  adminDisputeResolveSchema,
  adminKycDecisionSchema,
  adminPayoutDecisionSchema,
  adminPlatformSettingsSchema,
  adminPromoSchema,
  adminSubjectSchema,
  adminUserUpdateSchema,
  type AdminSystemHealthResponse,
  BOOKING_STATUSES,
  convertMinorCurrency,
  KYC_STATUSES,
  USER_ROLES,
} from '@tutorpulse/shared';
import { prismaRead, prismaWrite } from '../../lib/db.js';
import { writeAuditLog } from '../../lib/audit.js';
import {
  appCache,
  invalidateAdminCaches,
  invalidateCatalogCaches,
  invalidateSettingsCache,
  invalidateTeacherCaches,
} from '../../lib/cache.js';
import { backgroundJobQueue } from '../../lib/job-queue.js';
import { getRedisClient } from '../../lib/redis.js';
import { resilience, withDbCircuitBreaker } from '../../lib/resilience.js';
import { resolveSafeUploadPath } from '../../lib/upload.js';
import { invalidateAuthUserCache, requireRoles } from '../../middleware/auth.js';
import { isSocketRedisAdapterEnabled } from '../../realtime/socket.js';
import { enqueueNotificationEmail } from '../../services/mailer.service.js';
import { releaseEscrowOnCompletion } from '../../services/payment.service.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRoles('ADMIN');

  app.get(
    '/api/v1/admin/system-health',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const resSnap = resilience.getSnapshot();
      const cacheStats = appCache.getStats();
      const queueStats = backgroundJobQueue.getStats();
      const mem = process.memoryUsage();
      const toMb = (bytes: number) => Number((bytes / (1024 * 1024)).toFixed(2));
      const rawWorkerId = process.env.TUTORPULSE_CLUSTER_WORKER_ID;
      const clusterWorkerId = rawWorkerId ? Number(rawWorkerId) : null;

      const payload: AdminSystemHealthResponse = {
        status: resSnap.isDegraded ? 'degraded' : 'ok',
        timestamp: new Date().toISOString(),
        uptimeSeconds: Number(process.uptime().toFixed(2)),
        nodeVersion: process.version,
        process: {
          pid: process.pid,
          clusterWorkerId: Number.isFinite(clusterWorkerId) ? clusterWorkerId : null,
          memoryUsageMb: {
            rss: toMb(mem.rss),
            heapUsed: toMb(mem.heapUsed),
            heapTotal: toMb(mem.heapTotal),
            external: toMb(mem.external),
          },
          cpuLoadAvg1m: Number((os.loadavg()[0] ?? 0).toFixed(2)),
        },
        latency: {
          p50: resSnap.latency.p50,
          p95: resSnap.latency.p95,
          p99: resSnap.latency.p99,
          maxMs: resSnap.latency.maxMs,
          avgMs: resSnap.latency.avgMs,
          budgetMs: resilience.getBudgetMs(),
          withinSlaCount: resSnap.latency.withinSlaCount,
          totalRequests: resSnap.latency.totalRequests,
          errorCount: resSnap.latency.errorCount,
          timeoutCount: resSnap.latency.timeoutCount,
          statusCounts: resSnap.latency.statusCounts,
        },
        resilience: resSnap.resilience,
        cache: cacheStats,
        jobQueue: queueStats,
        architecture: {
          compression: 'br,gzip,deflate',
          readReplicaEnabled: prismaRead !== prismaWrite,
          redisRateLimitEnabled: Boolean(getRedisClient()),
          socketRedisAdapterEnabled: isSocketRedisAdapterEnabled(),
          clusterMode: Boolean(process.env.TUTORPULSE_CLUSTER_WORKER),
        },
      };

      return reply.send(payload);
    },
  );

  app.get(
    '/api/v1/admin/overview',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const payload = await appCache.getOrSetValue(
        'admin:overview',
        async () => {
          const [
            totalStudents,
            totalTeachers,
            pendingKycCount,
            activeBookingsCount,
            openDisputesCount,
            pendingPayoutsCount,
            revenueAgg,
            recentBookings,
          ] = await withDbCircuitBreaker(() =>
            Promise.all([
              prismaRead.user.count({ where: { role: 'STUDENT' } }),
              prismaRead.user.count({ where: { role: 'TEACHER' } }),
              prismaRead.teacherProfile.count({ where: { kycStatus: 'PENDING_REVIEW' } }),
              prismaRead.booking.count({
                where: { status: { in: ['CONFIRMED', 'IN_PROGRESS'] } },
              }),
              prismaRead.dispute.count({
                where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } },
              }),
              prismaRead.payoutRequest.count({ where: { status: 'PENDING' } }),
              prismaRead.booking.aggregate({
                where: {
                  escrowStatus: { in: ['HELD_IN_ESCROW', 'RELEASED_TO_TEACHER'] },
                },
                _sum: { totalPaidMinor: true, platformCommissionMinor: true },
                _count: { id: true },
              }),
              prismaRead.booking.findMany({
                orderBy: { createdAt: 'desc' },
                take: 10,
                include: {
                  subject: true,
                  student: {
                    include: { user: { select: { name: true, email: true } } },
                  },
                  teacher: {
                    include: { user: { select: { name: true, email: true } } },
                  },
                },
              }),
            ]),
          );

          return {
            kpis: {
              totalStudents,
              totalTeachers,
              pendingKycCount,
              activeBookingsCount,
              openDisputesCount,
              pendingPayoutsCount,
              grossVolumeMinor: revenueAgg._sum.totalPaidMinor ?? 0,
              platformRevenueMinor: revenueAgg._sum.platformCommissionMinor ?? 0,
              paidBookingsCount: revenueAgg._count.id,
            },
            recentBookings,
          };
        },
        {
          ttlMs: 15_000,
          l1TtlMs: 10_000,
          tags: ['admin', 'admin:overview'],
        },
      );

      return reply.send(payload);
    },
  );

  app.get(
    '/api/v1/admin/analytics',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const payload = await appCache.getOrSetValue(
        'admin:analytics',
        async () => {
          const now = new Date();
          const sixMonthsStart = new Date(
            Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 5, 1),
          );

          const bookings = await withDbCircuitBreaker(() =>
            prismaRead.booking.findMany({
              where: { createdAt: { gte: sixMonthsStart } },
              select: {
                createdAt: true,
                status: true,
                escrowStatus: true,
                mode: true,
                currency: true,
                totalPaidMinor: true,
                platformCommissionMinor: true,
                subjectId: true,
                subject: { select: { id: true, name: true, category: true } },
              },
            }),
          );

          const paidEscrows = new Set(['HELD_IN_ESCROW', 'RELEASED_TO_TEACHER']);

          const dailyMap = new Map<
            string,
            {
              date: string;
              label: string;
              bookingsCount: number;
              completedCount: number;
              grossVolumeMinor: number;
              platformRevenueMinor: number;
            }
          >();
          const dailyKeys: string[] = [];
          for (let i = 6; i >= 0; i--) {
            const d = new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i),
            );
            const key = d.toISOString().slice(0, 10);
            const label = d.toLocaleDateString('en-US', {
              month: 'short',
              day: 'numeric',
              timeZone: 'UTC',
            });
            dailyKeys.push(key);
            dailyMap.set(key, {
              date: key,
              label,
              bookingsCount: 0,
              completedCount: 0,
              grossVolumeMinor: 0,
              platformRevenueMinor: 0,
            });
          }

          const monthlyMap = new Map<
            string,
            {
              month: string;
              label: string;
              bookingsCount: number;
              completedCount: number;
              grossVolumeMinor: number;
              platformRevenueMinor: number;
            }
          >();
          const monthlyKeys: string[] = [];
          for (let i = 5; i >= 0; i--) {
            const m = new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1),
            );
            const key = m.toISOString().slice(0, 7);
            const label = m.toLocaleDateString('en-US', {
              month: 'short',
              year: 'numeric',
              timeZone: 'UTC',
            });
            monthlyKeys.push(key);
            monthlyMap.set(key, {
              month: key,
              label,
              bookingsCount: 0,
              completedCount: 0,
              grossVolumeMinor: 0,
              platformRevenueMinor: 0,
            });
          }

          const subjectAgg = new Map<
            string,
            {
              subjectId: string;
              name: string;
              category: string;
              bookingsCount: number;
              grossVolumeMinor: number;
              platformRevenueMinor: number;
            }
          >();

          const statusCounts = new Map<string, number>(
            BOOKING_STATUSES.map((s) => [s, 0]),
          );
          const modeBreakdown = { ONLINE: 0, IN_PERSON: 0 };

          for (const b of bookings) {
            const dayKey = b.createdAt.toISOString().slice(0, 10);
            const monthKey = b.createdAt.toISOString().slice(0, 7);
            const isPaid = paidEscrows.has(b.escrowStatus);
            const isCompleted = b.status === 'COMPLETED';
            const grossInr = isPaid
              ? convertMinorCurrency(b.totalPaidMinor, b.currency, 'INR')
              : 0;
            const commissionInr = isPaid
              ? convertMinorCurrency(b.platformCommissionMinor, b.currency, 'INR')
              : 0;

            const dayBucket = dailyMap.get(dayKey);
            if (dayBucket) {
              dayBucket.bookingsCount += 1;
              if (isCompleted) dayBucket.completedCount += 1;
              if (isPaid) {
                dayBucket.grossVolumeMinor += grossInr;
                dayBucket.platformRevenueMinor += commissionInr;
              }
            }

            const monthBucket = monthlyMap.get(monthKey);
            if (monthBucket) {
              monthBucket.bookingsCount += 1;
              if (isCompleted) monthBucket.completedCount += 1;
              if (isPaid) {
                monthBucket.grossVolumeMinor += grossInr;
                monthBucket.platformRevenueMinor += commissionInr;
              }
            }

            const subj = subjectAgg.get(b.subjectId) ?? {
              subjectId: b.subjectId,
              name: b.subject.name,
              category: b.subject.category,
              bookingsCount: 0,
              grossVolumeMinor: 0,
              platformRevenueMinor: 0,
            };
            subj.bookingsCount += 1;
            if (isPaid) {
              subj.grossVolumeMinor += grossInr;
              subj.platformRevenueMinor += commissionInr;
            }
            subjectAgg.set(b.subjectId, subj);

            statusCounts.set(b.status, (statusCounts.get(b.status) ?? 0) + 1);
            if (b.mode === 'ONLINE') modeBreakdown.ONLINE += 1;
            else if (b.mode === 'IN_PERSON') modeBreakdown.IN_PERSON += 1;
          }

          const daily = dailyKeys.map((k) => dailyMap.get(k)!);
          const monthly = monthlyKeys.map((k) => monthlyMap.get(k)!);
          const topSubjects = [...subjectAgg.values()]
            .sort(
              (a, b) =>
                b.grossVolumeMinor - a.grossVolumeMinor ||
                b.bookingsCount - a.bookingsCount,
            )
            .slice(0, 8);
          const statusBreakdown = BOOKING_STATUSES.map((status) => ({
            status,
            count: statusCounts.get(status) ?? 0,
          }));

          return {
            daily,
            monthly,
            topSubjects,
            statusBreakdown,
            modeBreakdown,
          };
        },
        {
          ttlMs: 20_000,
          l1TtlMs: 15_000,
          tags: ['admin', 'admin:analytics'],
        },
      );

      return reply.send(payload);
    },
  );

  app.get(
    '/api/v1/admin/kyc',
    { preHandler: adminGuard },
    async (request, reply) => {
      const querySchema = z.object({
        status: z.enum(KYC_STATUSES).optional(),
      });
      const parsedQuery = querySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid KYC status filter.',
        });
      }

      const { status } = parsedQuery.data;
      const teachers = await prismaRead.teacherProfile.findMany({
        where: status
          ? { kycStatus: status }
          : { kycStatus: { in: ['PENDING_REVIEW', 'APPROVED', 'REJECTED'] } },
        orderBy: { updatedAt: 'desc' },
        include: {
          user: { select: { id: true, name: true, email: true, phone: true, status: true } },
          documents: true,
          subjects: { include: { subject: true } },
        },
      });
      return reply.send({ teachers });
    },
  );

  app.patch(
    '/api/v1/admin/kyc/:teacherId',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { teacherId } = request.params as { teacherId: string };
      const parsed = adminKycDecisionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid KYC decision payload.',
        });
      }

      const existing = await prismaRead.teacherProfile.findUnique({
        where: { id: teacherId },
        select: { id: true, user: { select: { email: true, name: true } } },
      });
      if (!existing) {
        return reply.code(404).send({
          code: 'TEACHER_NOT_FOUND',
          message: 'Teacher profile not found.',
        });
      }

      const updated = await prismaWrite.$transaction(async (tx) => {
        const teacher = await tx.teacherProfile.update({
          where: { id: teacherId },
          data: {
            kycStatus: parsed.data.status,
            kycNotes: parsed.data.notes ?? null,
            ...(parsed.data.isFeatured !== undefined
              ? { isFeatured: parsed.data.isFeatured }
              : {}),
          },
        });

        await tx.notification.create({
          data: {
            userId: teacher.userId,
            title:
              parsed.data.status === 'APPROVED'
                ? 'KYC Approved — You Are Live!'
                : 'KYC Review Update',
            body:
              parsed.data.status === 'APPROVED'
                ? 'Your teacher profile is verified and visible to students.'
                : `KYC needs attention: ${parsed.data.notes ?? 'Please review and resubmit.'}`,
            link: '/teacher',
          },
        });

        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: 'ADMIN',
          action: `ADMIN_KYC_${parsed.data.status}`,
          targetType: 'TeacherProfile',
          targetId: teacherId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: { notes: parsed.data.notes },
        });

        return teacher;
      });

      await Promise.all([
        invalidateTeacherCaches(teacherId),
        invalidateAdminCaches(),
      ]);

      if (existing.user?.email) {
        enqueueNotificationEmail({
          to: existing.user.email,
          subject: `TutorPulse KYC Status: ${parsed.data.status}`,
          text:
            parsed.data.status === 'APPROVED'
              ? 'Your tutor profile is verified and live in search.'
              : `Your KYC review status was updated to ${parsed.data.status}.`,
        });
      }

      return reply.send({ teacher: updated });
    },
  );

  app.get(
    '/api/v1/admin/documents/:docId',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { docId } = request.params as { docId: string };
      const doc = await prismaRead.teacherDocument.findUnique({ where: { id: docId } });
      if (!doc) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Document missing.' });

      const filePath = resolveSafeUploadPath(doc.storageKey);
      if (!fs.existsSync(filePath)) {
        return reply.code(404).send({ code: 'FILE_MISSING', message: 'Stored file missing.' });
      }

      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header(
        'Content-Disposition',
        `attachment; filename="${doc.originalFilename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
      );
      reply.type(doc.mimeType);
      return reply.send(fs.createReadStream(filePath));
    },
  );

  app.get(
    '/api/v1/admin/users',
    { preHandler: adminGuard },
    async (request, reply) => {
      const querySchema = z.object({
        q: z.string().trim().max(100).optional(),
        role: z.enum(USER_ROLES).optional(),
        status: z.enum(ACCOUNT_STATUSES).optional(),
      });
      const parsedQuery = querySchema.safeParse(request.query);
      if (!parsedQuery.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid user query parameters.',
        });
      }

      const { q, role, status } = parsedQuery.data;
      const users = await prismaRead.user.findMany({
        where: {
          ...(role ? { role } : {}),
          ...(status ? { status } : {}),
          ...(q
            ? {
                OR: [
                  { name: { contains: q, mode: 'insensitive' } },
                  { email: { contains: q, mode: 'insensitive' } },
                ],
              }
            : {}),
        },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: {
          id: true,
          name: true,
          email: true,
          phone: true,
          role: true,
          status: true,
          totpEnabled: true,
          lastLoginAt: true,
          createdAt: true,
          wallet: { select: { availableMinor: true, pendingEscrowMinor: true, currency: true } },
          teacherProfile: { select: { id: true, kycStatus: true, hourlyRateMinor: true } },
        },
      });
      return reply.send({ users });
    },
  );

  app.patch(
    '/api/v1/admin/users/:userId',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { userId } = request.params as { userId: string };
      const parsed = adminUserUpdateSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid user update data.',
        });
      }

      if (userId === request.authUser!.id && parsed.data.status && parsed.data.status !== 'ACTIVE') {
        return reply.code(400).send({
          code: 'SELF_LOCKOUT_BLOCKED',
          message: 'You cannot suspend or ban your own admin account.',
        });
      }

      const existing = await prismaRead.user.findUnique({
        where: { id: userId },
        select: { id: true },
      });
      if (!existing) {
        return reply.code(404).send({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      }

      const updated = await prismaWrite.$transaction(async (tx) => {
        const user = await tx.user.update({
          where: { id: userId },
          data: {
            ...(parsed.data.role ? { role: parsed.data.role } : {}),
            ...(parsed.data.status ? { status: parsed.data.status } : {}),
          },
          select: { id: true, name: true, email: true, role: true, status: true },
        });

        if (parsed.data.status && parsed.data.status !== 'ACTIVE') {
          await tx.refreshToken.updateMany({
            where: { userId, revokedAt: null },
            data: { revokedAt: new Date() },
          });
        }

        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: 'ADMIN',
          action: 'ADMIN_USER_UPDATED',
          targetType: 'User',
          targetId: userId,
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
          metadata: parsed.data,
        });

        return user;
      });

      await Promise.all([
        invalidateAuthUserCache(userId),
        invalidateCatalogCaches(),
        invalidateAdminCaches(),
      ]);

      return reply.send({ user: updated });
    },
  );

  app.post(
    '/api/v1/admin/users/:userId/revoke-sessions',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { userId } = request.params as { userId: string };
      await prismaWrite.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: 'ADMIN',
          action: 'ADMIN_SESSIONS_REVOKED',
          targetType: 'User',
          targetId: userId,
          ipAddress: request.ip,
        });
      });
      await invalidateAuthUserCache(userId);
      return reply.send({ ok: true });
    },
  );

  app.get(
    '/api/v1/admin/bookings',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const bookings = await prismaRead.booking.findMany({
        orderBy: { createdAt: 'desc' },
        take: 150,
        include: {
          subject: true,
          student: { include: { user: { select: { id: true, name: true, email: true } } } },
          teacher: { include: { user: { select: { id: true, name: true, email: true } } } },
          dispute: true,
        },
      });
      return reply.send({ bookings });
    },
  );

  app.post(
    '/api/v1/admin/bookings/:id/override',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = adminBookingOverrideSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid override request.',
        });
      }

      const { action, reason, refundMinor } = parsed.data;
      try {
        if (action === 'RELEASE_ESCROW' || action === 'MARK_COMPLETED') {
          const booking = await releaseEscrowOnCompletion({
            bookingId: id,
            actorId: request.authUser!.id,
            actorRole: 'ADMIN',
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
          });
          await Promise.all([
            invalidateTeacherCaches(booking.teacherId),
            invalidateAdminCaches(),
          ]);
          return reply.send({ booking });
        }

        const updated = await prismaWrite.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${id} FOR UPDATE`;

          const booking = await tx.booking.findUnique({
            where: { id },
            include: { student: true, teacher: true },
          });
          if (!booking) throw new Error('BOOKING_NOT_FOUND');

          if (
            action === 'REFUND_STUDENT' &&
            booking.escrowStatus === 'REFUNDED_TO_STUDENT'
          ) {
            throw new Error('ALREADY_REFUNDED');
          }

          const creditAmount =
            refundMinor !== undefined
              ? Math.min(refundMinor, booking.totalPaidMinor)
              : booking.totalPaidMinor;

          if (booking.escrowStatus === 'HELD_IN_ESCROW' && creditAmount > 0) {
            const teacherWallet = await tx.wallet.upsert({
              where: { userId: booking.teacher.userId },
              update: {},
              create: { userId: booking.teacher.userId, currency: booking.currency },
            });
            const teacherEscrowInWallet = convertMinorCurrency(
              booking.teacherNetMinor,
              booking.currency,
              teacherWallet.currency,
            );
            await tx.wallet.update({
              where: { id: teacherWallet.id },
              data: {
                pendingEscrowMinor: {
                  decrement: Math.min(teacherWallet.pendingEscrowMinor, teacherEscrowInWallet),
                },
              },
            });

            const studentWallet = await tx.wallet.upsert({
              where: { userId: booking.student.userId },
              update: {},
              create: {
                userId: booking.student.userId,
                currency: booking.currency,
              },
            });
            const studentCreditInWallet = convertMinorCurrency(
              creditAmount,
              booking.currency,
              studentWallet.currency,
            );
            if (studentCreditInWallet > 0) {
              await tx.wallet.update({
                where: { id: studentWallet.id },
                data: { availableMinor: { increment: studentCreditInWallet } },
              });
              await tx.ledgerEntry.create({
                data: {
                  walletId: studentWallet.id,
                  bookingId: booking.id,
                  entryType: 'REFUND_CREDIT',
                  direction: 'CREDIT',
                  amountMinor: studentCreditInWallet,
                  currency: studentWallet.currency,
                  description: `Admin override refund: ${reason}`,
                },
              });
            }
          }

          const nextBooking = await tx.booking.update({
            where: { id: booking.id },
            data: {
              status: action === 'REFUND_STUDENT' ? 'REFUNDED' : 'CANCELLED',
              escrowStatus:
                action === 'REFUND_STUDENT'
                  ? 'REFUNDED_TO_STUDENT'
                  : booking.escrowStatus,
              cancellationReason: reason,
              cancelledBy: 'ADMIN',
              cancelledAt: new Date(),
            },
          });

          await writeAuditLog(tx, {
            actorId: request.authUser!.id,
            actorRole: 'ADMIN',
            action: `ADMIN_BOOKING_${action}`,
            targetType: 'Booking',
            targetId: booking.id,
            ipAddress: request.ip,
            metadata: { reason, creditAmount },
          });

          return nextBooking;
        });

        await Promise.all([
          invalidateTeacherCaches(updated.teacherId),
          invalidateAdminCaches(),
        ]);

        return reply.send({ booking: updated });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'OVERRIDE_FAILED';
        if (msg === 'BOOKING_NOT_FOUND') {
          return reply.code(404).send({ code: msg, message: 'Booking not found.' });
        }
        if (msg === 'ESCROW_NOT_HELD' || msg === 'ALREADY_REFUNDED') {
          return reply.code(400).send({
            code: msg,
            message:
              msg === 'ESCROW_NOT_HELD'
                ? 'Escrow is not currently held for this booking.'
                : 'Booking has already been refunded.',
          });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/v1/admin/payouts',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const payouts = await prismaRead.payoutRequest.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          teacher: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
        },
      });
      return reply.send({ payouts });
    },
  );

  app.patch(
    '/api/v1/admin/payouts/:id',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = adminPayoutDecisionSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid payout decision.',
        });
      }

      try {
        const payout = await prismaWrite.$transaction(async (tx) => {
          const existing = await tx.payoutRequest.findUnique({
            where: { id },
            include: { teacher: true },
          });
          if (!existing) throw new Error('PAYOUT_NOT_FOUND');

          if (existing.status === 'PAID' || existing.status === 'REJECTED') {
            throw new Error('INVALID_PAYOUT_TRANSITION');
          }
          if (existing.status === 'APPROVED' && parsed.data.status === 'APPROVED') {
            throw new Error('INVALID_PAYOUT_TRANSITION');
          }

          if (
            parsed.data.status === 'REJECTED' &&
            (existing.status === 'PENDING' || existing.status === 'APPROVED')
          ) {
            const wallet = await tx.wallet.upsert({
              where: { userId: existing.teacher.userId },
              update: { availableMinor: { increment: existing.amountMinor } },
              create: {
                userId: existing.teacher.userId,
                currency: existing.currency,
                availableMinor: existing.amountMinor,
              },
            });
            await tx.ledgerEntry.create({
              data: {
                walletId: wallet.id,
                payoutRequestId: existing.id,
                entryType: 'PAYOUT_REVERSAL',
                direction: 'CREDIT',
                amountMinor: existing.amountMinor,
                currency: existing.currency,
                description: `Payout rejected & reversed: ${parsed.data.notes ?? 'Admin decision'}`,
              },
            });
          }

          const updated = await tx.payoutRequest.update({
            where: { id },
            data: {
              status: parsed.data.status,
              referenceId: parsed.data.referenceId,
              adminNotes: parsed.data.notes,
              reviewedById: request.authUser!.id,
              reviewedAt: new Date(),
            },
          });

          await writeAuditLog(tx, {
            actorId: request.authUser!.id,
            actorRole: 'ADMIN',
            action: `ADMIN_PAYOUT_${parsed.data.status}`,
            targetType: 'PayoutRequest',
            targetId: id,
            ipAddress: request.ip,
            metadata: parsed.data,
          });

          return updated;
        });

        await invalidateAdminCaches();
        return reply.send({ payout });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'PAYOUT_UPDATE_FAILED';
        if (msg === 'PAYOUT_NOT_FOUND') {
          return reply.code(404).send({ code: msg, message: 'Payout request not found.' });
        }
        if (msg === 'INVALID_PAYOUT_TRANSITION') {
          return reply.code(400).send({
            code: msg,
            message: 'Payout has already reached a final or identical state.',
          });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/v1/admin/disputes',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const disputes = await prismaRead.dispute.findMany({
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: {
          openedBy: { select: { id: true, name: true, email: true, role: true } },
          booking: {
            include: {
              subject: true,
              otps: { select: { otpType: true, verifiedAt: true } },
              student: { include: { user: { select: { name: true, email: true } } } },
              teacher: { include: { user: { select: { name: true, email: true } } } },
            },
          },
        },
      });
      return reply.send({ disputes });
    },
  );

  app.post(
    '/api/v1/admin/disputes/:id/resolve',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = adminDisputeResolveSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid dispute resolution payload.',
        });
      }

      try {
        const resolved = await prismaWrite.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Dispute" WHERE id = ${id} FOR UPDATE`;

          const dispute = await tx.dispute.findUnique({
            where: { id },
            include: {
              booking: { include: { student: true, teacher: true } },
            },
          });
          if (!dispute) throw new Error('DISPUTE_NOT_FOUND');

          if (['RESOLVED_REFUND', 'RESOLVED_RELEASE', 'RESOLVED_SPLIT'].includes(dispute.status)) {
            throw new Error('DISPUTE_ALREADY_RESOLVED');
          }

          await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${dispute.bookingId} FOR UPDATE`;

          const booking = dispute.booking;
          const teacherWallet = await tx.wallet.upsert({
            where: { userId: booking.teacher.userId },
            update: {},
            create: { userId: booking.teacher.userId, currency: booking.currency },
          });
          const studentWallet = await tx.wallet.upsert({
            where: { userId: booking.student.userId },
            update: {},
            create: { userId: booking.student.userId, currency: booking.currency },
          });

          const teacherEscrowInWallet = convertMinorCurrency(
            booking.teacherNetMinor,
            booking.currency,
            teacherWallet.currency,
          );
          const pendingDec =
            booking.escrowStatus === 'HELD_IN_ESCROW'
              ? Math.min(teacherWallet.pendingEscrowMinor, teacherEscrowInWallet)
              : 0;

          let studentRefund = 0;
          let teacherCredit = 0;

          if (parsed.data.resolution === 'RESOLVED_REFUND') {
            studentRefund = booking.totalPaidMinor;
          } else if (parsed.data.resolution === 'RESOLVED_RELEASE') {
            teacherCredit = booking.teacherNetMinor;
          } else {
            const requestedRefund =
              parsed.data.studentRefundMinor ?? Math.floor(booking.totalPaidMinor / 2);
            studentRefund = Math.min(booking.totalPaidMinor, Math.max(0, requestedRefund));
            const remaining = Math.max(0, booking.totalPaidMinor - studentRefund);
            const netRatio =
              booking.totalPaidMinor > 0
                ? booking.teacherNetMinor / booking.totalPaidMinor
                : 0.85;
            teacherCredit = Math.max(0, Math.floor(remaining * netRatio));
          }

          const studentRefundInWallet = convertMinorCurrency(
            studentRefund,
            booking.currency,
            studentWallet.currency,
          );
          const teacherCreditInWallet = convertMinorCurrency(
            teacherCredit,
            booking.currency,
            teacherWallet.currency,
          );

          await tx.wallet.update({
            where: { id: teacherWallet.id },
            data: {
              ...(pendingDec > 0 ? { pendingEscrowMinor: { decrement: pendingDec } } : {}),
              ...(teacherCreditInWallet > 0
                ? { availableMinor: { increment: teacherCreditInWallet } }
                : {}),
            },
          });

          if (studentRefundInWallet > 0) {
            await tx.wallet.update({
              where: { id: studentWallet.id },
              data: { availableMinor: { increment: studentRefundInWallet } },
            });
            await tx.ledgerEntry.create({
              data: {
                walletId: studentWallet.id,
                bookingId: booking.id,
                entryType: 'REFUND_CREDIT',
                direction: 'CREDIT',
                amountMinor: studentRefundInWallet,
                currency: studentWallet.currency,
                description: `Dispute resolved (${parsed.data.resolution})`,
              },
            });
          }

          if (teacherCreditInWallet > 0) {
            await tx.ledgerEntry.create({
              data: {
                walletId: teacherWallet.id,
                bookingId: booking.id,
                entryType: 'ESCROW_RELEASE',
                direction: 'CREDIT',
                amountMinor: teacherCreditInWallet,
                currency: teacherWallet.currency,
                description: `Dispute settlement (${parsed.data.resolution})`,
              },
            });
          }

          await tx.booking.update({
            where: { id: booking.id },
            data: {
              status:
                parsed.data.resolution === 'RESOLVED_RELEASE'
                  ? 'COMPLETED'
                  : 'REFUNDED',
              escrowStatus:
                parsed.data.resolution === 'RESOLVED_RELEASE'
                  ? 'RELEASED_TO_TEACHER'
                  : parsed.data.resolution === 'RESOLVED_SPLIT'
                    ? 'PARTIAL_REFUND'
                    : 'REFUNDED_TO_STUDENT',
            },
          });

          const updatedDispute = await tx.dispute.update({
            where: { id },
            data: {
              status: parsed.data.resolution,
              resolutionNotes: parsed.data.resolutionNotes,
              resolvedById: request.authUser!.id,
              resolvedAt: new Date(),
            },
          });

          await writeAuditLog(tx, {
            actorId: request.authUser!.id,
            actorRole: 'ADMIN',
            action: 'ADMIN_DISPUTE_RESOLVED',
            targetType: 'Dispute',
            targetId: id,
            ipAddress: request.ip,
            metadata: {
              resolution: parsed.data.resolution,
              studentRefund,
              teacherCredit,
            },
          });

          return updatedDispute;
        });

        await Promise.all([
          invalidateTeacherCaches(),
          invalidateAdminCaches(),
        ]);

        return reply.send({ dispute: resolved });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'DISPUTE_RESOLVE_FAILED';
        if (msg === 'DISPUTE_NOT_FOUND') {
          return reply.code(404).send({ code: msg, message: 'Dispute not found.' });
        }
        if (msg === 'DISPUTE_ALREADY_RESOLVED') {
          return reply.code(400).send({
            code: msg,
            message: 'This dispute has already been resolved.',
          });
        }
        throw err;
      }
    },
  );

  app.get(
    '/api/v1/admin/settings',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const settings = await appCache.getOrSetValue(
        'config:platform-setting:row',
        async () =>
          withDbCircuitBreaker(() =>
            prismaWrite.platformSetting.upsert({
              where: { id: 'default' },
              update: {},
              create: { id: 'default' },
            }),
          ),
        {
          ttlMs: 60_000,
          l1TtlMs: 30_000,
          tags: ['settings'],
        },
      );
      return reply.send({ settings });
    },
  );

  app.put(
    '/api/v1/admin/settings',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = adminPlatformSettingsSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid platform settings.',
          details: parsed.error.flatten(),
        });
      }

      const settings = await prismaWrite.$transaction(async (tx) => {
        const updated = await tx.platformSetting.upsert({
          where: { id: 'default' },
          update: parsed.data,
          create: { id: 'default', ...parsed.data },
        });
        await writeAuditLog(tx, {
          actorId: request.authUser!.id,
          actorRole: 'ADMIN',
          action: 'ADMIN_SETTINGS_UPDATED',
          targetType: 'PlatformSetting',
          targetId: 'default',
          ipAddress: request.ip,
          metadata: parsed.data,
        });
        return updated;
      });

      await invalidateSettingsCache();
      return reply.send({ settings });
    },
  );

  app.get(
    '/api/v1/admin/promos',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const promos = await prismaRead.promoCode.findMany({
        orderBy: { createdAt: 'desc' },
      });
      return reply.send({ promos });
    },
  );

  app.post(
    '/api/v1/admin/promos',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = adminPromoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid promo code payload.',
          details: parsed.error.flatten(),
        });
      }

      const existing = await prismaRead.promoCode.findUnique({
        where: { code: parsed.data.code },
        select: { id: true },
      });
      if (existing) {
        return reply.code(409).send({
          code: 'PROMO_EXISTS',
          message: 'A promo code with this code already exists.',
        });
      }

      const promo = await prismaWrite.promoCode.create({
        data: {
          ...parsed.data,
          expiresAt: parsed.data.expiresAt ? new Date(parsed.data.expiresAt) : null,
        },
      });
      return reply.code(201).send({ promo });
    },
  );

  app.patch(
    '/api/v1/admin/promos/:id/toggle',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prismaRead.promoCode.findUnique({ where: { id } });
      if (!existing) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Promo not found.' });
      const promo = await prismaWrite.promoCode.update({
        where: { id },
        data: { isActive: !existing.isActive },
      });
      return reply.send({ promo });
    },
  );

  app.post(
    '/api/v1/admin/subjects',
    { preHandler: adminGuard },
    async (request, reply) => {
      const parsed = adminSubjectSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid subject payload.',
        });
      }
      const existing = await prismaRead.subject.findUnique({
        where: { slug: parsed.data.slug },
        select: { id: true },
      });
      if (existing) {
        return reply.code(409).send({
          code: 'SUBJECT_EXISTS',
          message: 'A subject with this slug already exists.',
        });
      }
      const subject = await prismaWrite.subject.create({ data: parsed.data });
      await Promise.all([invalidateCatalogCaches(), invalidateAdminCaches()]);
      return reply.code(201).send({ subject });
    },
  );

  app.patch(
    '/api/v1/admin/subjects/:id/toggle',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prismaRead.subject.findUnique({ where: { id } });
      if (!existing) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Subject not found.' });
      const subject = await prismaWrite.subject.update({
        where: { id },
        data: { isActive: !existing.isActive },
      });
      await Promise.all([invalidateCatalogCaches(), invalidateAdminCaches()]);
      return reply.send({ subject });
    },
  );

  app.get(
    '/api/v1/admin/audit-logs',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { action } = request.query as { action?: string };
      const logs = await prismaRead.auditLog.findMany({
        where: action ? { action: { contains: action, mode: 'insensitive' } } : {},
        orderBy: { createdAt: 'desc' },
        take: 150,
        include: {
          actor: { select: { id: true, name: true, email: true, role: true } },
        },
      });
      return reply.send({ logs });
    },
  );
}
