import fs from 'node:fs';
import type { FastifyInstance } from 'fastify';
import {
  adminBookingOverrideSchema,
  adminDisputeResolveSchema,
  adminKycDecisionSchema,
  adminPayoutDecisionSchema,
  adminPlatformSettingsSchema,
  adminPromoSchema,
  adminSubjectSchema,
  adminUserUpdateSchema,
} from '@tutorpulse/shared';
import { prisma } from '../../lib/prisma.js';
import { writeAuditLog } from '../../lib/audit.js';
import { resolveSafeUploadPath } from '../../lib/upload.js';
import { requireRoles } from '../../middleware/auth.js';
import { releaseEscrowOnCompletion } from '../../services/payment.service.js';

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  const adminGuard = requireRoles('ADMIN');

  app.get(
    '/api/v1/admin/overview',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const [
        totalStudents,
        totalTeachers,
        pendingKycCount,
        activeBookingsCount,
        openDisputesCount,
        pendingPayoutsCount,
        revenueAgg,
        recentBookings,
      ] = await Promise.all([
        prisma.user.count({ where: { role: 'STUDENT' } }),
        prisma.user.count({ where: { role: 'TEACHER' } }),
        prisma.teacherProfile.count({ where: { kycStatus: 'PENDING_REVIEW' } }),
        prisma.booking.count({
          where: { status: { in: ['CONFIRMED', 'IN_PROGRESS'] } },
        }),
        prisma.dispute.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
        prisma.payoutRequest.count({ where: { status: 'PENDING' } }),
        prisma.booking.aggregate({
          where: { escrowStatus: { in: ['HELD_IN_ESCROW', 'RELEASED_TO_TEACHER'] } },
          _sum: { totalPaidMinor: true, platformCommissionMinor: true },
          _count: { id: true },
        }),
        prisma.booking.findMany({
          orderBy: { createdAt: 'desc' },
          take: 10,
          include: {
            subject: true,
            student: { include: { user: { select: { name: true, email: true } } } },
            teacher: { include: { user: { select: { name: true, email: true } } } },
          },
        }),
      ]);

      return reply.send({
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
      });
    },
  );

  app.get(
    '/api/v1/admin/kyc',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { status } = request.query as { status?: string };
      const teachers = await prisma.teacherProfile.findMany({
        where: status
          ? { kycStatus: status as 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'DRAFT' }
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

      const updated = await prisma.$transaction(async (tx) => {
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

      return reply.send({ teacher: updated });
    },
  );

  app.get(
    '/api/v1/admin/documents/:docId',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { docId } = request.params as { docId: string };
      const doc = await prisma.teacherDocument.findUnique({ where: { id: docId } });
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
      const { q, role } = request.query as { q?: string; role?: string };
      const users = await prisma.user.findMany({
        where: {
          ...(role ? { role: role as 'STUDENT' | 'TEACHER' | 'ADMIN' } : {}),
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

      const updated = await prisma.$transaction(async (tx) => {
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

      return reply.send({ user: updated });
    },
  );

  app.post(
    '/api/v1/admin/users/:userId/revoke-sessions',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { userId } = request.params as { userId: string };
      await prisma.$transaction(async (tx) => {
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
      return reply.send({ ok: true });
    },
  );

  app.get(
    '/api/v1/admin/bookings',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const bookings = await prisma.booking.findMany({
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
      if (action === 'RELEASE_ESCROW' || action === 'MARK_COMPLETED') {
        const booking = await releaseEscrowOnCompletion({
          bookingId: id,
          actorId: request.authUser!.id,
          actorRole: 'ADMIN',
          ipAddress: request.ip,
          userAgent: request.headers['user-agent'],
        });
        return reply.send({ booking });
      }

      const updated = await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id },
          include: { student: true, teacher: true },
        });
        if (!booking) throw new Error('BOOKING_NOT_FOUND');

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
          await tx.wallet.update({
            where: { id: teacherWallet.id },
            data: {
              pendingEscrowMinor: {
                decrement: Math.min(teacherWallet.pendingEscrowMinor, booking.teacherNetMinor),
              },
            },
          });

          const studentWallet = await tx.wallet.upsert({
            where: { userId: booking.student.userId },
            update: { availableMinor: { increment: creditAmount } },
            create: {
              userId: booking.student.userId,
              currency: booking.currency,
              availableMinor: creditAmount,
            },
          });
          await tx.ledgerEntry.create({
            data: {
              walletId: studentWallet.id,
              bookingId: booking.id,
              entryType: 'REFUND_CREDIT',
              direction: 'CREDIT',
              amountMinor: creditAmount,
              currency: booking.currency,
              description: `Admin override refund: ${reason}`,
            },
          });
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

      return reply.send({ booking: updated });
    },
  );

  app.get(
    '/api/v1/admin/payouts',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const payouts = await prisma.payoutRequest.findMany({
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

      const payout = await prisma.$transaction(async (tx) => {
        const existing = await tx.payoutRequest.findUnique({
          where: { id },
          include: { teacher: true },
        });
        if (!existing) throw new Error('PAYOUT_NOT_FOUND');

        if (parsed.data.status === 'REJECTED' && existing.status === 'PENDING') {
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

      return reply.send({ payout });
    },
  );

  app.get(
    '/api/v1/admin/disputes',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const disputes = await prisma.dispute.findMany({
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

      const resolved = await prisma.$transaction(async (tx) => {
        const dispute = await tx.dispute.findUnique({
          where: { id },
          include: {
            booking: { include: { student: true, teacher: true } },
          },
        });
        if (!dispute) throw new Error('DISPUTE_NOT_FOUND');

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

        const pendingDec = Math.min(
          teacherWallet.pendingEscrowMinor,
          booking.teacherNetMinor,
        );

        let studentRefund = 0;
        let teacherCredit = 0;

        if (parsed.data.resolution === 'RESOLVED_REFUND') {
          studentRefund = booking.totalPaidMinor;
        } else if (parsed.data.resolution === 'RESOLVED_RELEASE') {
          teacherCredit = booking.teacherNetMinor;
        } else {
          studentRefund =
            parsed.data.studentRefundMinor ?? Math.floor(booking.totalPaidMinor / 2);
          teacherCredit = Math.max(
            0,
            Math.floor((booking.totalPaidMinor - studentRefund) * 0.85),
          );
        }

        await tx.wallet.update({
          where: { id: teacherWallet.id },
          data: {
            pendingEscrowMinor: { decrement: pendingDec },
            availableMinor: { increment: teacherCredit },
          },
        });

        if (studentRefund > 0) {
          await tx.wallet.update({
            where: { id: studentWallet.id },
            data: { availableMinor: { increment: studentRefund } },
          });
          await tx.ledgerEntry.create({
            data: {
              walletId: studentWallet.id,
              bookingId: booking.id,
              entryType: 'REFUND_CREDIT',
              direction: 'CREDIT',
              amountMinor: studentRefund,
              currency: booking.currency,
              description: `Dispute resolved (${parsed.data.resolution})`,
            },
          });
        }

        if (teacherCredit > 0) {
          await tx.ledgerEntry.create({
            data: {
              walletId: teacherWallet.id,
              bookingId: booking.id,
              entryType: 'ESCROW_RELEASE',
              direction: 'CREDIT',
              amountMinor: teacherCredit,
              currency: booking.currency,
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

      return reply.send({ dispute: resolved });
    },
  );

  app.get(
    '/api/v1/admin/settings',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const settings = await prisma.platformSetting.upsert({
        where: { id: 'default' },
        update: {},
        create: { id: 'default' },
      });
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

      const settings = await prisma.$transaction(async (tx) => {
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

      return reply.send({ settings });
    },
  );

  app.get(
    '/api/v1/admin/promos',
    { preHandler: adminGuard },
    async (_request, reply) => {
      const promos = await prisma.promoCode.findMany({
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

      const promo = await prisma.promoCode.create({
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
      const existing = await prisma.promoCode.findUnique({ where: { id } });
      if (!existing) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Promo not found.' });
      const promo = await prisma.promoCode.update({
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
      const subject = await prisma.subject.create({ data: parsed.data });
      return reply.code(201).send({ subject });
    },
  );

  app.patch(
    '/api/v1/admin/subjects/:id/toggle',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const existing = await prisma.subject.findUnique({ where: { id } });
      if (!existing) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Subject not found.' });
      const subject = await prisma.subject.update({
        where: { id },
        data: { isActive: !existing.isActive },
      });
      return reply.send({ subject });
    },
  );

  app.get(
    '/api/v1/admin/audit-logs',
    { preHandler: adminGuard },
    async (request, reply) => {
      const { action } = request.query as { action?: string };
      const logs = await prisma.auditLog.findMany({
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
