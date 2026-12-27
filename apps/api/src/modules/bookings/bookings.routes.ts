import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import {
  calculateBookingQuote,
  calculateCancellationRefund,
  cancelBookingSchema,
  chatMessageSchema,
  checkoutBookingSchema,
  convertMinorCurrency,
  createBookingSchema,
  createDisputeSchema,
  DEFAULT_POLICY,
  maskContactDetails,
  reviewSchema,
  sessionNoteSchema,
  verifyBookingOtpSchema,
} from '@tutorpulse/shared';
import { prisma } from '../../lib/prisma.js';
import { sha256Hex, timingSafeEqualString } from '../../lib/crypto.js';
import { writeAuditLog } from '../../lib/audit.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { runWithIdempotency } from '../../services/idempotency.js';
import { assertNoBookingOverlapTx } from '../../services/slots.service.js';
import {
  finalizeConfirmedBookingEscrow,
  getPaymentAdapter,
  releaseEscrowOnCompletion,
} from '../../services/payment.service.js';

async function getPlatformPolicy() {
  const settings = await prisma.platformSetting.findUnique({
    where: { id: 'default' },
  });
  return (
    settings ?? {
      platformCommissionBps: DEFAULT_POLICY.platformCommissionBps,
      fullRefundHours: DEFAULT_POLICY.fullRefundHours,
      partialRefundMinHours: DEFAULT_POLICY.partialRefundMinHours,
      partialRefundFeeBps: DEFAULT_POLICY.partialRefundFeeBps,
    }
  );
}

async function computeQuoteForRequest(input: {
  teacherId: string;
  durationMinutes: number;
  sessionCount: number;
  currency: 'INR' | 'USD';
  promoCode?: string;
}) {
  const [teacher, policy] = await Promise.all([
    prisma.teacherProfile.findUnique({
      where: { id: input.teacherId },
      include: { user: { select: { status: true } } },
    }),
    getPlatformPolicy(),
  ]);

  if (!teacher || teacher.kycStatus !== 'APPROVED' || teacher.user.status !== 'ACTIVE') {
    throw new Error('TEACHER_UNAVAILABLE');
  }

  const rateInRequestedCurrency =
    teacher.currency === input.currency
      ? teacher.hourlyRateMinor
      : convertMinorCurrency(teacher.hourlyRateMinor, teacher.currency, input.currency);

  const packDiscountBps =
    input.sessionCount === 10
      ? teacher.pack10DiscountBps
      : input.sessionCount === 5
        ? teacher.pack5DiscountBps
        : 0;

  let promoRecord: {
    id: string;
    code: string;
    discountType: string;
    value: number;
    maxDiscountMinor: number | null;
    minOrderMinor: number;
    maxUses: number;
    usedCount: number;
    isActive: boolean;
    expiresAt: Date | null;
  } | null = null;

  if (input.promoCode) {
    promoRecord = await prisma.promoCode.findUnique({
      where: { code: input.promoCode.toUpperCase() },
    });
    if (
      !promoRecord ||
      !promoRecord.isActive ||
      promoRecord.usedCount >= promoRecord.maxUses ||
      (promoRecord.expiresAt && promoRecord.expiresAt < new Date())
    ) {
      throw new Error('INVALID_PROMO');
    }
  }

  const initialQuote = calculateBookingQuote({
    hourlyRateMinor: rateInRequestedCurrency,
    durationMinutes: input.durationMinutes,
    sessionCount: input.sessionCount,
    packDiscountBps,
    commissionBps: policy.platformCommissionBps,
  });

  if (promoRecord && initialQuote.studentTotalMinor < promoRecord.minOrderMinor) {
    throw new Error('PROMO_MIN_ORDER_NOT_MET');
  }

  const quote = calculateBookingQuote({
    hourlyRateMinor: rateInRequestedCurrency,
    durationMinutes: input.durationMinutes,
    sessionCount: input.sessionCount,
    packDiscountBps,
    promoType: promoRecord
      ? (promoRecord.discountType as 'PERCENT' | 'FLAT')
      : undefined,
    promoValue: promoRecord?.value,
    promoMaxDiscountMinor: promoRecord?.maxDiscountMinor ?? undefined,
    commissionBps: policy.platformCommissionBps,
  });

  return { teacher, policy, promoRecord, rateInRequestedCurrency, quote };
}

function sanitizeBookingForViewer(
  booking: Record<string, unknown> & {
    student?: { userId?: string };
    otps?: Array<{
      id: string;
      otpType: string;
      devPreviewCode: string | null;
      verifiedAt: Date | null;
      attempts: number;
      expiresAt: Date;
    }>;
  },
  viewerId: string,
  viewerRole: string,
) {
  const canSeeOtpCode =
    viewerRole === 'ADMIN' || booking.student?.userId === viewerId;

  if (Array.isArray(booking.otps)) {
    return {
      ...booking,
      otps: booking.otps.map((o) => ({
        id: o.id,
        otpType: o.otpType,
        verifiedAt: o.verifiedAt,
        attempts: o.attempts,
        expiresAt: o.expiresAt,
        code: canSeeOtpCode ? o.devPreviewCode : null,
      })),
    };
  }
  return booking;
}

export async function bookingRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/v1/bookings/quote', async (request, reply) => {
    const parsed = createBookingSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: 'VALIDATION_ERROR',
        message: 'Invalid booking quote inputs.',
        details: parsed.error.flatten(),
      });
    }

    try {
      const { quote, rateInRequestedCurrency } = await computeQuoteForRequest({
        teacherId: parsed.data.teacherId,
        durationMinutes: parsed.data.durationMinutes,
        sessionCount: parsed.data.sessionCount,
        currency: parsed.data.currency,
        promoCode: parsed.data.promoCode,
      });

      return reply.send({
        hourlyRateMinor: rateInRequestedCurrency,
        currency: parsed.data.currency,
        quote,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'QUOTE_FAILED';
      return reply.code(400).send({ code: msg, message: msg.replace(/_/g, ' ') });
    }
  });

  app.post(
    '/api/v1/bookings',
    { preHandler: requireRoles('STUDENT') },
    async (request, reply) => {
      const parsed = createBookingSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid booking details.',
          details: parsed.error.flatten(),
        });
      }

      const userId = request.authUser!.id;
      const data = parsed.data;

      return runWithIdempotency<Record<string, unknown>>(
        request,
        reply,
        userId,
        'POST /api/v1/bookings',
        async () => {
          const studentProfile = await prisma.studentProfile.findUnique({
            where: { userId },
          });
          if (!studentProfile) {
            return {
              statusCode: 404,
              body: { code: 'STUDENT_PROFILE_MISSING', message: 'Student profile missing.' },
            };
          }

          let quoteData;
          try {
            quoteData = await computeQuoteForRequest({
              teacherId: data.teacherId,
              durationMinutes: data.durationMinutes,
              sessionCount: data.sessionCount,
              currency: data.currency,
              promoCode: data.promoCode,
            });
          } catch (err) {
            const code = err instanceof Error ? err.message : 'QUOTE_FAILED';
            return { statusCode: 400, body: { code, message: code.replace(/_/g, ' ') } };
          }

          const { teacher, promoRecord, rateInRequestedCurrency, quote } = quoteData;

          if (teacher.userId === userId) {
            return {
              statusCode: 400,
              body: { code: 'SELF_BOOKING_BLOCKED', message: 'You cannot book yourself.' },
            };
          }

          if (
            teacher.teachingMode !== 'HYBRID' &&
            teacher.teachingMode !== data.mode
          ) {
            return {
              statusCode: 400,
              body: {
                code: 'MODE_UNSUPPORTED',
                message: `Teacher only conducts ${teacher.teachingMode} sessions.`,
              },
            };
          }

          const startTime = new Date(data.startTime);
          if (startTime.getTime() <= Date.now() + 15 * 60 * 1000) {
            return {
              statusCode: 400,
              body: {
                code: 'INVALID_START_TIME',
                message: 'Bookings must start at least 15 minutes in the future.',
              },
            };
          }
          const endTime = new Date(
            startTime.getTime() + data.durationMinutes * 60 * 1000,
          );

          try {
            const booking = await prisma.$transaction(
              async (tx) => {
                await assertNoBookingOverlapTx(
                  tx,
                  teacher.id,
                  startTime,
                  endTime,
                );

                if (promoRecord) {
                  await tx.promoCode.update({
                    where: { id: promoRecord.id },
                    data: { usedCount: { increment: 1 } },
                  });
                }

                const bookingCode = `TP-${new Date().getFullYear()}-${crypto
                  .randomBytes(3)
                  .toString('hex')
                  .toUpperCase()}`;

                return tx.booking.create({
                  data: {
                    bookingCode,
                    studentId: studentProfile.id,
                    teacherId: teacher.id,
                    subjectId: data.subjectId,
                    startTime,
                    endTime,
                    durationMinutes: data.durationMinutes,
                    mode: data.mode,
                    sessionCount: data.sessionCount,
                    status: 'PENDING_PAYMENT',
                    escrowStatus: 'UNPAID',
                    hourlyRateMinor: rateInRequestedCurrency,
                    baseTuitionMinor: quote.baseTuitionMinor,
                    packDiscountMinor: quote.packDiscountMinor,
                    promoDiscountMinor: quote.promoDiscountMinor,
                    totalPaidMinor: quote.studentTotalMinor,
                    platformCommissionMinor: quote.platformCommissionMinor,
                    teacherNetMinor: quote.teacherNetMinor,
                    currency: data.currency,
                    promoCode: promoRecord?.code ?? null,
                    addressLine: data.addressLine,
                    city: data.city,
                    studentNotes: data.studentNotes,
                    classroomRoomId: `room_${crypto.randomUUID()}`,
                  },
                  include: {
                    subject: true,
                    teacher: { include: { user: { select: { id: true, name: true } } } },
                  },
                });
              },
              { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
            );

            return { statusCode: 201, body: { booking } };
          } catch (err) {
            if (err instanceof Error && err.message === 'SLOT_ALREADY_BOOKED') {
              return {
                statusCode: 409,
                body: {
                  code: 'SLOT_ALREADY_BOOKED',
                  message: 'This time slot was just reserved. Please pick another slot.',
                },
              };
            }
            throw err;
          }
        },
      );
    },
  );

  app.get(
    '/api/v1/bookings',
    { preHandler: requireAuth },
    async (request, reply) => {
      const user = request.authUser!;
      const where: Prisma.BookingWhereInput =
        user.role === 'ADMIN'
          ? {}
          : user.role === 'TEACHER'
            ? { teacher: { userId: user.id } }
            : { student: { userId: user.id } };

      const bookings = await prisma.booking.findMany({
        where,
        orderBy: { startTime: 'desc' },
        take: 100,
        include: {
          subject: true,
          student: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
          teacher: {
            include: { user: { select: { id: true, name: true, email: true } } },
          },
          otps: {
            select: {
              id: true,
              otpType: true,
              devPreviewCode: true,
              verifiedAt: true,
              attempts: true,
              expiresAt: true,
            },
          },
          sessionNote: true,
          review: true,
          dispute: true,
        },
      });

      return reply.send({
        bookings: bookings.map((b) =>
          sanitizeBookingForViewer(b, user.id, user.role),
        ),
      });
    },
  );

  app.get(
    '/api/v1/bookings/:id',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = request.authUser!;

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: {
          subject: true,
          student: { include: { user: { select: { id: true, name: true, email: true } } } },
          teacher: { include: { user: { select: { id: true, name: true, email: true } } } },
          otps: {
            select: {
              id: true,
              otpType: true,
              devPreviewCode: true,
              verifiedAt: true,
              attempts: true,
              expiresAt: true,
            },
          },
          paymentTransaction: true,
          sessionNote: true,
          review: true,
          dispute: true,
        },
      });

      if (!booking) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      }

      const isParticipant =
        booking.student.userId === user.id ||
        booking.teacher.userId === user.id ||
        user.role === 'ADMIN';

      if (!isParticipant) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }

      return reply.send({
        booking: sanitizeBookingForViewer(booking, user.id, user.role),
      });
    },
  );

  app.post(
    '/api/v1/bookings/:id/checkout',
    {
      preHandler: requireRoles('STUDENT'),
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = checkoutBookingSchema.safeParse(request.body ?? {});
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid checkout parameters.',
        });
      }

      const userId = request.authUser!.id;
      const idemHeader = request.headers['idempotency-key'];
      const idempotencyKey =
        (Array.isArray(idemHeader) ? idemHeader[0] : idemHeader) ||
        `checkout_${id}_${crypto.randomUUID()}`;

      return runWithIdempotency<Record<string, unknown>>(
        request,
        reply,
        userId,
        `POST /api/v1/bookings/${id}/checkout`,
        async () => {
          const booking = await prisma.booking.findUnique({
            where: { id },
            include: { student: true },
          });

          if (!booking) {
            return { statusCode: 404, body: { code: 'NOT_FOUND', message: 'Booking not found.' } };
          }
          if (booking.student.userId !== userId) {
            return { statusCode: 403, body: { code: 'FORBIDDEN', message: 'Not your booking.' } };
          }
          if (booking.status !== 'PENDING_PAYMENT') {
            return {
              statusCode: 400,
              body: { code: 'ALREADY_PROCESSED', message: 'Booking is not awaiting payment.' },
            };
          }

          const adapter = getPaymentAdapter(parsed.data.provider);
          const intent = await adapter.chargeOrCreateOrder({
            bookingId: booking.id,
            amountMinor: booking.totalPaidMinor,
            currency: booking.currency,
            paymentMethod: parsed.data.paymentMethod,
            sandboxOutcome: parsed.data.sandboxOutcome,
          });

          if (intent.status === 'FAILED') {
            return {
              statusCode: 402,
              body: { code: 'PAYMENT_FAILED', message: intent.message, intent },
            };
          }

          if (intent.status === 'REQUIRES_ACTION') {
            return {
              statusCode: 202,
              body: { status: 'REQUIRES_ACTION', intent },
            };
          }

          const confirmed = await finalizeConfirmedBookingEscrow({
            bookingId: booking.id,
            payerUserId: userId,
            provider: parsed.data.provider,
            providerOrderId: intent.providerOrderId,
            providerPaymentId: intent.providerPaymentId ?? intent.providerOrderId,
            paymentMethod: parsed.data.paymentMethod,
            idempotencyKey,
            useWalletBalance: parsed.data.useWalletBalance,
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
          });

          return {
            statusCode: 200,
            body: {
              ...confirmed,
              intent,
            },
          };
        },
      );
    },
  );

  app.post(
    '/api/v1/bookings/:id/verify-otp',
    {
      preHandler: requireRoles('TEACHER', 'ADMIN'),
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
    },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = verifyBookingOtpSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Provide otpType (START or END) and a 6-digit code.',
        });
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { teacher: true, otps: true },
      });

      if (!booking) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      }
      if (
        request.authUser!.role !== 'ADMIN' &&
        booking.teacher.userId !== request.authUser!.id
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Not your booking.' });
      }
      if (booking.mode !== 'IN_PERSON') {
        return reply.code(400).send({
          code: 'INVALID_MODE',
          message: 'OTP check-in applies only to in-person home tuition.',
        });
      }

      const otpRow = booking.otps.find((o) => o.otpType === parsed.data.otpType);
      if (!otpRow) {
        return reply.code(404).send({ code: 'OTP_NOT_FOUND', message: 'OTP record missing.' });
      }
      if (otpRow.verifiedAt) {
        return reply.code(400).send({ code: 'OTP_ALREADY_USED', message: 'OTP already verified.' });
      }
      if (otpRow.attempts >= otpRow.maxAttempts) {
        return reply.code(429).send({
          code: 'OTP_LOCKED',
          message: 'Maximum OTP attempts exceeded. Contact Admin support.',
        });
      }
      if (otpRow.expiresAt < new Date()) {
        return reply.code(400).send({ code: 'OTP_EXPIRED', message: 'OTP has expired.' });
      }

      if (parsed.data.otpType === 'END') {
        const startOtp = booking.otps.find((o) => o.otpType === 'START');
        if (!startOtp?.verifiedAt) {
          return reply.code(400).send({
            code: 'START_OTP_REQUIRED',
            message: 'Verify the arrival Start OTP before entering the End OTP.',
          });
        }
      }

      const submittedHash = sha256Hex(parsed.data.code);
      if (!timingSafeEqualString(otpRow.codeHash, submittedHash)) {
        await prisma.bookingOtp.update({
          where: { id: otpRow.id },
          data: { attempts: { increment: 1 } },
        });
        return reply.code(400).send({
          code: 'INVALID_OTP',
          message: 'Incorrect 6-digit OTP code.',
        });
      }

      await prisma.bookingOtp.update({
        where: { id: otpRow.id },
        data: { verifiedAt: new Date() },
      });

      if (parsed.data.otpType === 'START') {
        const updated = await prisma.booking.update({
          where: { id: booking.id },
          data: { status: 'IN_PROGRESS', startedAt: new Date() },
        });
        return reply.send({ booking: updated, message: 'Arrival verified. Session started!' });
      }

      const completed = await releaseEscrowOnCompletion({
        bookingId: booking.id,
        actorId: request.authUser!.id,
        actorRole: request.authUser!.role,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
      return reply.send({
        booking: completed,
        message: 'Completion OTP verified. Escrow released to your wallet!',
      });
    },
  );

  app.post(
    '/api/v1/bookings/:id/complete',
    { preHandler: requireRoles('TEACHER', 'ADMIN') },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { teacher: true },
      });

      if (!booking) {
        return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      }
      if (
        request.authUser!.role !== 'ADMIN' &&
        booking.teacher.userId !== request.authUser!.id
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }
      if (booking.mode === 'IN_PERSON' && request.authUser!.role !== 'ADMIN') {
        return reply.code(400).send({
          code: 'OTP_REQUIRED_FOR_IN_PERSON',
          message: 'In-person classes must be completed using the student End OTP.',
        });
      }
      if (!['CONFIRMED', 'IN_PROGRESS'].includes(booking.status)) {
        return reply.code(400).send({
          code: 'INVALID_STATUS',
          message: 'Only active bookings can be marked completed.',
        });
      }

      const completed = await releaseEscrowOnCompletion({
        bookingId: booking.id,
        actorId: request.authUser!.id,
        actorRole: request.authUser!.role,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
      });
      return reply.send({ booking: completed });
    },
  );

  app.post(
    '/api/v1/bookings/:id/cancel',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = cancelBookingSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Provide a cancellation reason.',
        });
      }

      const user = request.authUser!;
      const policy = await getPlatformPolicy();

      const result = await prisma.$transaction(async (tx) => {
        const booking = await tx.booking.findUnique({
          where: { id },
          include: { student: true, teacher: true },
        });
        if (!booking) throw new Error('BOOKING_NOT_FOUND');

        const isStudent = booking.student.userId === user.id;
        const isTeacher = booking.teacher.userId === user.id;
        const isAdmin = user.role === 'ADMIN';
        if (!isStudent && !isTeacher && !isAdmin) throw new Error('FORBIDDEN');

        if (!['PENDING_PAYMENT', 'CONFIRMED'].includes(booking.status)) {
          throw new Error('CANNOT_CANCEL_CURRENT_STATUS');
        }

        if (booking.status === 'PENDING_PAYMENT') {
          const cancelled = await tx.booking.update({
            where: { id: booking.id },
            data: {
              status: 'CANCELLED',
              cancellationReason: parsed.data.reason,
              cancelledBy: user.role,
              cancelledAt: new Date(),
            },
          });
          return { booking: cancelled, refund: null };
        }

        const hoursUntilStart =
          (booking.startTime.getTime() - Date.now()) / (60 * 60 * 1000);

        const refundCalc = calculateCancellationRefund({
          totalPaidMinor: booking.totalPaidMinor,
          hoursUntilStart,
          cancelledBy: isAdmin ? 'ADMIN' : isTeacher ? 'TEACHER' : 'STUDENT',
          fullRefundHours: policy.fullRefundHours,
          partialRefundMinHours: policy.partialRefundMinHours,
          partialRefundFeeBps: policy.partialRefundFeeBps,
          commissionBps: policy.platformCommissionBps,
        });

        const teacherWallet = await tx.wallet.upsert({
          where: { userId: booking.teacher.userId },
          update: {},
          create: { userId: booking.teacher.userId, currency: booking.currency },
        });

        const decrementPending = Math.min(
          teacherWallet.pendingEscrowMinor,
          booking.teacherNetMinor,
        );

        await tx.wallet.update({
          where: { id: teacherWallet.id },
          data: {
            pendingEscrowMinor: { decrement: decrementPending },
            availableMinor: { increment: refundCalc.teacherCompensationMinor },
          },
        });

        if (refundCalc.studentRefundMinor > 0) {
          const studentWallet = await tx.wallet.upsert({
            where: { userId: booking.student.userId },
            update: { availableMinor: { increment: refundCalc.studentRefundMinor } },
            create: {
              userId: booking.student.userId,
              currency: booking.currency,
              availableMinor: refundCalc.studentRefundMinor,
            },
          });
          await tx.ledgerEntry.create({
            data: {
              walletId: studentWallet.id,
              bookingId: booking.id,
              entryType: 'REFUND_CREDIT',
              direction: 'CREDIT',
              amountMinor: refundCalc.studentRefundMinor,
              currency: booking.currency,
              description: `Cancellation refund (${refundCalc.tier}) for ${booking.bookingCode}`,
            },
          });
        }

        if (refundCalc.teacherCompensationMinor > 0) {
          await tx.ledgerEntry.create({
            data: {
              walletId: teacherWallet.id,
              bookingId: booking.id,
              entryType: 'ESCROW_RELEASE',
              direction: 'CREDIT',
              amountMinor: refundCalc.teacherCompensationMinor,
              currency: booking.currency,
              description: `Late cancellation compensation for ${booking.bookingCode}`,
            },
          });
        }

        const cancelled = await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: refundCalc.studentRefundMinor > 0 ? 'REFUNDED' : 'CANCELLED',
            escrowStatus:
              refundCalc.tier === 'FULL_REFUND'
                ? 'REFUNDED_TO_STUDENT'
                : refundCalc.tier === 'PARTIAL_REFUND'
                  ? 'PARTIAL_REFUND'
                  : 'RELEASED_TO_TEACHER',
            cancellationReason: parsed.data.reason,
            cancelledBy: user.role,
            cancelledAt: new Date(),
          },
        });

        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: user.role,
          action: 'BOOKING_CANCELLED',
          targetType: 'Booking',
          targetId: booking.id,
          ipAddress: request.ip,
          metadata: { ...refundCalc, reason: parsed.data.reason },
        });

        return { booking: cancelled, refund: refundCalc };
      });

      return reply.send(result);
    },
  );

  app.post(
    '/api/v1/bookings/:id/notes',
    { preHandler: requireRoles('TEACHER', 'ADMIN') },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = sessionNoteSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Invalid session notes payload.',
        });
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { teacher: true },
      });
      if (!booking) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      if (
        request.authUser!.role !== 'ADMIN' &&
        booking.teacher.userId !== request.authUser!.id
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }

      const note = await prisma.sessionNote.upsert({
        where: { bookingId: booking.id },
        update: {
          summary: parsed.data.summary,
          homework: parsed.data.homework,
          resourceLinks: parsed.data.resourceLinks ?? [],
        },
        create: {
          bookingId: booking.id,
          teacherId: booking.teacherId,
          summary: parsed.data.summary,
          homework: parsed.data.homework,
          resourceLinks: parsed.data.resourceLinks ?? [],
        },
      });

      return reply.send({ sessionNote: note });
    },
  );

  app.post(
    '/api/v1/bookings/:id/review',
    { preHandler: requireRoles('STUDENT') },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = reviewSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Provide rating (1-5) and review comment.',
        });
      }

      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { student: true, review: true },
      });

      if (!booking) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      if (booking.student.userId !== request.authUser!.id) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Not your booking.' });
      }
      if (booking.status !== 'COMPLETED') {
        return reply.code(400).send({
          code: 'SESSION_NOT_COMPLETED',
          message: 'Reviews can only be submitted after session completion.',
        });
      }
      if (booking.review) {
        return reply.code(409).send({ code: 'ALREADY_REVIEWED', message: 'Already reviewed.' });
      }

      const review = await prisma.$transaction(async (tx) => {
        const created = await tx.review.create({
          data: {
            bookingId: booking.id,
            studentId: booking.studentId,
            teacherId: booking.teacherId,
            rating: parsed.data.rating,
            comment: parsed.data.comment,
          },
        });

        const agg = await tx.review.aggregate({
          where: { teacherId: booking.teacherId },
          _avg: { rating: true },
          _count: { rating: true },
        });

        await tx.teacherProfile.update({
          where: { id: booking.teacherId },
          data: {
            averageRating: Number((agg._avg.rating ?? parsed.data.rating).toFixed(2)),
            totalReviews: agg._count.rating,
          },
        });

        return created;
      });

      return reply.code(201).send({ review });
    },
  );

  app.post(
    '/api/v1/bookings/:id/dispute',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = createDisputeSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Provide a clear dispute explanation.',
        });
      }

      const user = request.authUser!;
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { student: true, teacher: true, dispute: true },
      });

      if (!booking) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      if (
        booking.student.userId !== user.id &&
        booking.teacher.userId !== user.id &&
        user.role !== 'ADMIN'
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }
      if (booking.dispute) {
        return reply.code(409).send({ code: 'DISPUTE_EXISTS', message: 'Dispute already opened.' });
      }

      const dispute = await prisma.$transaction(async (tx) => {
        const d = await tx.dispute.create({
          data: {
            bookingId: booking.id,
            openedById: user.id,
            reason: parsed.data.reason,
          },
        });
        await tx.booking.update({
          where: { id: booking.id },
          data: { status: 'DISPUTED' },
        });
        await writeAuditLog(tx, {
          actorId: user.id,
          actorRole: user.role,
          action: 'DISPUTE_OPENED',
          targetType: 'Dispute',
          targetId: d.id,
          ipAddress: request.ip,
        });
        return d;
      });

      return reply.code(201).send({ dispute });
    },
  );

  app.get(
    '/api/v1/bookings/:id/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = request.authUser!;
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { student: true, teacher: true },
      });
      if (!booking) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      if (
        booking.student.userId !== user.id &&
        booking.teacher.userId !== user.id &&
        user.role !== 'ADMIN'
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }

      const messages = await prisma.classroomMessage.findMany({
        where: { bookingId: id },
        orderBy: { createdAt: 'asc' },
        include: { sender: { select: { id: true, name: true, role: true } } },
      });
      return reply.send({ messages });
    },
  );

  app.post(
    '/api/v1/bookings/:id/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = chatMessageSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({ code: 'VALIDATION_ERROR', message: 'Message cannot be empty.' });
      }

      const user = request.authUser!;
      const booking = await prisma.booking.findUnique({
        where: { id },
        include: { student: true, teacher: true },
      });
      if (!booking) return reply.code(404).send({ code: 'NOT_FOUND', message: 'Booking not found.' });
      if (
        booking.student.userId !== user.id &&
        booking.teacher.userId !== user.id &&
        user.role !== 'ADMIN'
      ) {
        return reply.code(403).send({ code: 'FORBIDDEN', message: 'Access denied.' });
      }

      const allowContacts = ['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(booking.status);
      const { sanitized, wasMasked } = maskContactDetails(
        parsed.data.content,
        allowContacts,
      );

      const message = await prisma.classroomMessage.create({
        data: {
          bookingId: id,
          senderId: user.id,
          content: sanitized,
          wasMasked,
        },
        include: { sender: { select: { id: true, name: true, role: true } } },
      });

      return reply.code(201).send({ message });
    },
  );
}
