import crypto from 'node:crypto';
import { Prisma } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import {
  bookingQuoteSchema,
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
  rescheduleBookingSchema,
  reviewSchema,
  sessionNoteSchema,
  validatePromoSchema,
  verifyBookingOtpSchema,
} from '@tutorpulse/shared';
import { prismaRead, prismaWrite } from '../../lib/db.js';
import { sha256Hex, timingSafeEqualString } from '../../lib/crypto.js';
import { enqueueAuditLog, writeAuditLog } from '../../lib/audit.js';
import {
  appCache,
  invalidateAdminCaches,
  invalidateTeacherCaches,
  invalidateTeacherSlotsCache,
} from '../../lib/cache.js';
import { withDbCircuitBreaker } from '../../lib/resilience.js';
import { requireAuth, requireRoles } from '../../middleware/auth.js';
import { runWithIdempotency } from '../../services/idempotency.js';
import { assertNoBookingOverlapTx } from '../../services/slots.service.js';
import {
  enqueueNotificationEmail,
  enqueueNotificationFanout,
} from '../../services/mailer.service.js';
import {
  finalizeConfirmedBookingEscrow,
  getPaymentAdapter,
  releaseEscrowOnCompletion,
  releaseEscrowOnCompletionTx,
} from '../../services/payment.service.js';

async function getPlatformPolicy() {
  return appCache.getOrSetValue(
    'config:platform-setting',
    async () => {
      const settings = await withDbCircuitBreaker(() =>
        prismaRead.platformSetting.findUnique({
          where: { id: 'default' },
        }),
      );
      return (
        settings ?? {
          platformCommissionBps: DEFAULT_POLICY.platformCommissionBps,
          fullRefundHours: DEFAULT_POLICY.fullRefundHours,
          partialRefundMinHours: DEFAULT_POLICY.partialRefundMinHours,
          partialRefundFeeBps: DEFAULT_POLICY.partialRefundFeeBps,
        }
      );
    },
    {
      ttlMs: 60_000,
      l1TtlMs: 30_000,
      tags: ['settings'],
    },
  );
}

async function computeQuoteForRequest(input: {
  teacherId: string;
  durationMinutes: number;
  sessionCount: number;
  currency: 'INR' | 'USD';
  promoCode?: string;
}) {
            const [teacher, policy] = await withDbCircuitBreaker(() =>
    Promise.all([
      prismaRead.teacherProfile.findUnique({
        where: { id: input.teacherId },
        include: { user: { select: { status: true } } },
      }),
      getPlatformPolicy(),
    ]),
  );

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
    promoRecord = await prismaRead.promoCode.findUnique({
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

  // PromoCode amounts (minOrderMinor, maxDiscountMinor, FLAT value) are stored in INR minor units
  const minOrderInCurrency = promoRecord
    ? convertMinorCurrency(promoRecord.minOrderMinor, 'INR', input.currency)
    : 0;
  const maxDiscountInCurrency =
    promoRecord?.maxDiscountMinor !== null && promoRecord?.maxDiscountMinor !== undefined
      ? convertMinorCurrency(promoRecord.maxDiscountMinor, 'INR', input.currency)
      : undefined;
  const promoValueInCurrency = promoRecord
    ? promoRecord.discountType === 'FLAT'
      ? convertMinorCurrency(promoRecord.value, 'INR', input.currency)
      : promoRecord.value
    : undefined;

  if (promoRecord && initialQuote.studentTotalMinor < minOrderInCurrency) {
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
    promoValue: promoValueInCurrency,
    promoMaxDiscountMinor: maxDiscountInCurrency,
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
  app.post(
    '/api/v1/promos/validate',
    { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } },
    async (request, reply) => {
      const parsed = validatePromoSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Enter a valid promo code to preview.',
          details: parsed.error.flatten(),
        });
      }

      const data = parsed.data;
      const promo = await prismaRead.promoCode.findUnique({
        where: { code: data.code.toUpperCase() },
      });

      if (!promo || !promo.isActive) {
        return reply.send({
          valid: false,
          code: 'INVALID_PROMO',
          message: 'Promo code is invalid or inactive.',
          discountMinor: 0,
        });
      }

      if (promo.expiresAt && promo.expiresAt < new Date()) {
        return reply.send({
          valid: false,
          code: 'PROMO_EXPIRED',
          message: 'This promo code has expired.',
          discountMinor: 0,
        });
      }

      if (promo.usedCount >= promo.maxUses) {
        return reply.send({
          valid: false,
          code: 'PROMO_EXHAUSTED',
          message: 'This promo code has reached its redemption limit.',
          discountMinor: 0,
        });
      }

      const targetCurrency = data.currency ?? 'INR';
      let orderAmountMinor = data.orderAmountMinor;
      if (orderAmountMinor === undefined && data.teacherId && data.durationMinutes) {
        try {
          const base = await computeQuoteForRequest({
            teacherId: data.teacherId,
            durationMinutes: data.durationMinutes,
            sessionCount: data.sessionCount ?? 1,
            currency: targetCurrency,
          });
          orderAmountMinor = base.quote.studentTotalMinor;
        } catch (err) {
          const errCode = err instanceof Error ? err.message : 'QUOTE_FAILED';
          return reply.code(400).send({
            code: errCode,
            message: errCode.replace(/_/g, ' '),
          });
        }
      }

      const minOrderInCurrency = convertMinorCurrency(
        promo.minOrderMinor,
        'INR',
        targetCurrency,
      );
      const maxDiscountInCurrency =
        promo.maxDiscountMinor !== null && promo.maxDiscountMinor !== undefined
          ? convertMinorCurrency(promo.maxDiscountMinor, 'INR', targetCurrency)
          : null;
      const promoValueInCurrency =
        promo.discountType === 'FLAT'
          ? convertMinorCurrency(promo.value, 'INR', targetCurrency)
          : promo.value;

      if (orderAmountMinor !== undefined && orderAmountMinor < minOrderInCurrency) {
        return reply.send({
          valid: false,
          code: 'PROMO_MIN_ORDER_NOT_MET',
          message: 'Order total does not meet the minimum amount for this promo code.',
          minOrderMinor: minOrderInCurrency,
          currency: targetCurrency,
          discountMinor: 0,
        });
      }

      let discountMinor = 0;
      let finalTotalMinor = orderAmountMinor ?? 0;
      if (orderAmountMinor !== undefined && orderAmountMinor > 0) {
        const preview = calculateBookingQuote({
          hourlyRateMinor: orderAmountMinor,
          durationMinutes: 60,
          sessionCount: 1,
          promoType: promo.discountType as 'PERCENT' | 'FLAT',
          promoValue: promoValueInCurrency,
          promoMaxDiscountMinor: maxDiscountInCurrency ?? undefined,
        });
        discountMinor = preview.promoDiscountMinor;
        finalTotalMinor = preview.studentTotalMinor;
      }

      return reply.send({
        valid: true,
        currency: targetCurrency,
        promo: {
          code: promo.code,
          discountType: promo.discountType,
          value: promoValueInCurrency,
          maxDiscountMinor: maxDiscountInCurrency,
          minOrderMinor: minOrderInCurrency,
          expiresAt: promo.expiresAt,
        },
        discountMinor,
        finalTotalMinor,
        message: 'Promo code is valid and ready to apply!',
      });
    },
  );

  app.post('/api/v1/bookings/quote', async (request, reply) => {
    const parsed = bookingQuoteSchema.safeParse(request.body);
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
          const studentProfile = await prismaRead.studentProfile.findUnique({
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

          const teacherSubject = await prismaRead.teacherSubject.findUnique({
            where: {
              teacherId_subjectId: {
                teacherId: teacher.id,
                subjectId: data.subjectId,
              },
            },
            include: { subject: { select: { isActive: true } } },
          });
          if (!teacherSubject || !teacherSubject.subject.isActive) {
            return {
              statusCode: 400,
              body: {
                code: 'TEACHER_SUBJECT_MISMATCH',
                message: 'Selected teacher does not offer this active subject.',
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
            const booking = await prismaWrite.$transaction(
              async (tx) => {
                await assertNoBookingOverlapTx(
                  tx,
                  teacher.id,
                  startTime,
                  endTime,
                );

                if (promoRecord) {
                  const promoUpdated = await tx.promoCode.updateMany({
                    where: {
                      id: promoRecord.id,
                      isActive: true,
                      usedCount: { lt: promoRecord.maxUses },
                    },
                    data: { usedCount: { increment: 1 } },
                  });
                  if (promoUpdated.count === 0) {
                    throw new Error('INVALID_PROMO');
                  }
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

            await Promise.all([
              invalidateTeacherSlotsCache(teacher.id),
              invalidateAdminCaches(),
            ]);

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
            if (err instanceof Error && err.message === 'INVALID_PROMO') {
              return {
                statusCode: 400,
                body: {
                  code: 'INVALID_PROMO',
                  message: 'Promo code is no longer valid or has reached its usage limit.',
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

      const bookings = await prismaRead.booking.findMany({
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

      const booking = await prismaRead.booking.findUnique({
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
          const booking = await prismaRead.booking.findUnique({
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

          await Promise.all([
            invalidateTeacherSlotsCache(booking.teacherId),
            invalidateAdminCaches(),
          ]);

          enqueueNotificationEmail({
            to: request.authUser!.email,
            subject: `Booking Confirmed (${booking.bookingCode})`,
            text: `Your booking ${booking.bookingCode} is confirmed and held securely in escrow.`,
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

      const user = request.authUser!;
      const submittedHash = sha256Hex(parsed.data.code);

      try {
        const outcome = await prismaWrite.$transaction(async (tx) => {
          const booking = await tx.booking.findUnique({
            where: { id },
            include: { teacher: true, otps: true },
          });

          if (!booking) throw new Error('BOOKING_NOT_FOUND');
          if (user.role !== 'ADMIN' && booking.teacher.userId !== user.id) {
            throw new Error('FORBIDDEN');
          }
          if (booking.mode !== 'IN_PERSON') {
            throw new Error('INVALID_MODE');
          }
          if (!['CONFIRMED', 'IN_PROGRESS'].includes(booking.status)) {
            throw new Error('INVALID_STATUS');
          }

          const otpRow = booking.otps.find((o) => o.otpType === parsed.data.otpType);
          if (!otpRow) throw new Error('OTP_NOT_FOUND');

          await tx.$queryRaw`SELECT id FROM "BookingOtp" WHERE id = ${otpRow.id} FOR UPDATE`;
          const freshOtp = await tx.bookingOtp.findUnique({ where: { id: otpRow.id } });
          if (!freshOtp) throw new Error('OTP_NOT_FOUND');

          if (freshOtp.verifiedAt) throw new Error('OTP_ALREADY_USED');
          if (freshOtp.attempts >= freshOtp.maxAttempts) throw new Error('OTP_LOCKED');
          if (freshOtp.expiresAt < new Date()) throw new Error('OTP_EXPIRED');

          if (parsed.data.otpType === 'END') {
            const startOtp = booking.otps.find((o) => o.otpType === 'START');
            if (!startOtp?.verifiedAt) throw new Error('START_OTP_REQUIRED');
          }

          if (!timingSafeEqualString(freshOtp.codeHash, submittedHash)) {
            const updatedOtp = await tx.bookingOtp.update({
              where: { id: freshOtp.id },
              data: { attempts: { increment: 1 } },
            });
            return {
              kind: 'INVALID_OTP' as const,
              attemptsRemaining: Math.max(0, updatedOtp.maxAttempts - updatedOtp.attempts),
            };
          }

          await tx.bookingOtp.update({
            where: { id: freshOtp.id },
            data: { verifiedAt: new Date() },
          });

          if (parsed.data.otpType === 'START') {
            const updated = await tx.booking.update({
              where: { id: booking.id },
              data: { status: 'IN_PROGRESS', startedAt: new Date() },
            });
            return { kind: 'STARTED' as const, booking: updated };
          }

          const completed = await releaseEscrowOnCompletionTx(tx, {
            bookingId: booking.id,
            actorId: user.id,
            actorRole: user.role,
            ipAddress: request.ip,
            userAgent: request.headers['user-agent'],
          });
          return { kind: 'COMPLETED' as const, booking: completed };
        });

        if (outcome.kind === 'INVALID_OTP') {
          return reply.code(400).send({
            code: 'INVALID_OTP',
            message: 'Incorrect 6-digit OTP code.',
            attemptsRemaining: outcome.attemptsRemaining,
          });
        }

        if (outcome.kind === 'STARTED') {
          return reply.send({
            booking: outcome.booking,
            message: 'Arrival verified. Session started!',
          });
        }

        await Promise.all([
          invalidateTeacherCaches(outcome.booking.teacherId),
          invalidateAdminCaches(),
        ]);

        return reply.send({
          booking: outcome.booking,
          message: 'Completion OTP verified. Escrow released to your wallet!',
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'OTP_ERROR';
        if (msg === 'BOOKING_NOT_FOUND' || msg === 'OTP_NOT_FOUND') {
          return reply.code(404).send({
            code: msg,
            message: msg === 'BOOKING_NOT_FOUND' ? 'Booking not found.' : 'OTP record missing.',
          });
        }
        if (msg === 'FORBIDDEN') {
          return reply.code(403).send({ code: 'FORBIDDEN', message: 'Not your booking.' });
        }
        if (msg === 'OTP_LOCKED') {
          return reply.code(429).send({
            code: 'OTP_LOCKED',
            message: 'Maximum OTP attempts exceeded. Contact Admin support.',
          });
        }
        const messageMap: Record<string, string> = {
          INVALID_MODE: 'OTP check-in applies only to in-person home tuition.',
          INVALID_STATUS: 'OTP can only be verified on confirmed or active bookings.',
          OTP_ALREADY_USED: 'OTP already verified.',
          OTP_EXPIRED: 'OTP has expired.',
          START_OTP_REQUIRED: 'Verify the arrival Start OTP before entering the End OTP.',
        };
        return reply.code(400).send({
          code: msg,
          message: messageMap[msg] ?? 'OTP verification failed.',
        });
      }
    },
  );

  app.post(
    '/api/v1/bookings/:id/complete',
    { preHandler: requireRoles('TEACHER', 'ADMIN') },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const booking = await prismaRead.booking.findUnique({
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
      await Promise.all([
        invalidateTeacherCaches(booking.teacherId),
        invalidateAdminCaches(),
      ]);
      return reply.send({ booking: completed });
    },
  );

  app.post(
    '/api/v1/bookings/:id/reschedule',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const parsed = rescheduleBookingSchema.safeParse(request.body);
      if (!parsed.success) {
        return reply.code(400).send({
          code: 'VALIDATION_ERROR',
          message: 'Provide a valid ISO start time with timezone offset.',
          details: parsed.error.flatten(),
        });
      }

      const user = request.authUser!;
      const policy = await getPlatformPolicy();
      const newStart = new Date(parsed.data.startTime);

      if (newStart.getTime() <= Date.now() + 15 * 60 * 1000) {
        return reply.code(400).send({
          code: 'INVALID_START_TIME',
          message: 'Rescheduled session must start at least 15 minutes in the future.',
        });
      }

      try {
        const updated = await prismaWrite.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${id} FOR UPDATE`;

            const booking = await tx.booking.findUnique({
              where: { id },
              include: {
                student: true,
                teacher: true,
                subject: true,
              },
            });

            if (!booking) throw new Error('BOOKING_NOT_FOUND');

            const isStudent = booking.student.userId === user.id;
            const isTeacher = booking.teacher.userId === user.id;
            const isAdmin = user.role === 'ADMIN';
            if (!isStudent && !isTeacher && !isAdmin) {
              throw new Error('FORBIDDEN');
            }

            if (!['PENDING_PAYMENT', 'CONFIRMED'].includes(booking.status)) {
              throw new Error('CANNOT_RESCHEDULE_CURRENT_STATUS');
            }

            if (isStudent && !isTeacher && !isAdmin && booking.status === 'CONFIRMED') {
              const hoursUntilCurrentStart =
                (booking.startTime.getTime() - Date.now()) / (60 * 60 * 1000);
              if (hoursUntilCurrentStart < policy.fullRefundHours) {
                throw new Error('RESCHEDULE_CUTOFF_PASSED');
              }
            }

            const newEnd = new Date(
              newStart.getTime() + booking.durationMinutes * 60 * 1000,
            );

            await assertNoBookingOverlapTx(
              tx,
              booking.teacherId,
              newStart,
              newEnd,
              booking.id,
            );

            const previousStartTime = booking.startTime;

            const saved = await tx.booking.update({
              where: { id: booking.id },
              data: {
                startTime: newStart,
                endTime: newEnd,
              },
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
              },
            });

            if (booking.mode === 'IN_PERSON') {
              await tx.bookingOtp.updateMany({
                where: { bookingId: booking.id, verifiedAt: null },
                data: {
                  expiresAt: new Date(newEnd.getTime() + 6 * 60 * 60 * 1000),
                },
              });
            }

            await tx.notification.createMany({
              data: [
                {
                  userId: booking.student.userId,
                  title: 'Session Rescheduled',
                  body: `Booking ${booking.bookingCode} (${booking.subject.name}) moved to ${newStart.toISOString()}.`,
                  link: '/student',
                },
                {
                  userId: booking.teacher.userId,
                  title: 'Session Rescheduled',
                  body: `Booking ${booking.bookingCode} (${booking.subject.name}) moved to ${newStart.toISOString()}.`,
                  link: '/teacher',
                },
              ],
            });

            await writeAuditLog(tx, {
              actorId: user.id,
              actorRole: user.role,
              action: 'BOOKING_RESCHEDULED',
              targetType: 'Booking',
              targetId: booking.id,
              ipAddress: request.ip,
              userAgent: request.headers['user-agent'],
              metadata: {
                previousStartTime: previousStartTime.toISOString(),
                newStartTime: newStart.toISOString(),
                reason: parsed.data.reason ?? null,
              },
            });

            return saved;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );

        await Promise.all([
          invalidateTeacherSlotsCache(updated.teacherId),
          invalidateAdminCaches(),
        ]);

        enqueueNotificationEmail({
          to: request.authUser!.email,
          subject: `Session Rescheduled (${updated.bookingCode})`,
          text: `Your booking ${updated.bookingCode} has been rescheduled to ${updated.startTime.toISOString()}.`,
        });

        return reply.send({
          booking: sanitizeBookingForViewer(updated, user.id, user.role),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'RESCHEDULE_FAILED';
        if (msg === 'BOOKING_NOT_FOUND') {
          return reply.code(404).send({ code: msg, message: 'Booking not found.' });
        }
        if (msg === 'FORBIDDEN') {
          return reply.code(403).send({ code: msg, message: 'Access denied.' });
        }
        if (msg === 'SLOT_ALREADY_BOOKED') {
          return reply.code(409).send({
            code: msg,
            message: 'Teacher already has another session around the selected time.',
          });
        }
        if (msg === 'RESCHEDULE_CUTOFF_PASSED') {
          return reply.code(400).send({
            code: msg,
            message: `Confirmed sessions can only be rescheduled by students at least ${policy.fullRefundHours} hours before start time.`,
          });
        }
        if (msg === 'CANNOT_RESCHEDULE_CURRENT_STATUS') {
          return reply.code(400).send({
            code: msg,
            message: 'Only pending or confirmed bookings can be rescheduled.',
          });
        }
        throw err;
      }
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

      try {
        const result = await prismaWrite.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${id} FOR UPDATE`;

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
            await writeAuditLog(tx, {
              actorId: user.id,
              actorRole: user.role,
              action: 'BOOKING_CANCELLED',
              targetType: 'Booking',
              targetId: booking.id,
              ipAddress: request.ip,
              metadata: { reason: parsed.data.reason, unpaid: true },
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

          const teacherEscrowInWallet = convertMinorCurrency(
            booking.teacherNetMinor,
            booking.currency,
            teacherWallet.currency,
          );
          const teacherCompInWallet = convertMinorCurrency(
            refundCalc.teacherCompensationMinor,
            booking.currency,
            teacherWallet.currency,
          );

          const decrementPending = Math.min(
            teacherWallet.pendingEscrowMinor,
            teacherEscrowInWallet,
          );

          await tx.wallet.update({
            where: { id: teacherWallet.id },
            data: {
              pendingEscrowMinor: { decrement: decrementPending },
              availableMinor: { increment: teacherCompInWallet },
            },
          });

          if (refundCalc.studentRefundMinor > 0) {
            const studentWallet = await tx.wallet.upsert({
              where: { userId: booking.student.userId },
              update: {},
              create: {
                userId: booking.student.userId,
                currency: booking.currency,
              },
            });
            const studentRefundInWallet = convertMinorCurrency(
              refundCalc.studentRefundMinor,
              booking.currency,
              studentWallet.currency,
            );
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
                  description: `Cancellation refund (${refundCalc.tier}) for ${booking.bookingCode}`,
                },
              });
            }
          }

          if (teacherCompInWallet > 0) {
            await tx.ledgerEntry.create({
              data: {
                walletId: teacherWallet.id,
                bookingId: booking.id,
                entryType: 'ESCROW_RELEASE',
                direction: 'CREDIT',
                amountMinor: teacherCompInWallet,
                currency: teacherWallet.currency,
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

          await tx.notification.createMany({
            data: [
              {
                userId: booking.student.userId,
                title: 'Booking Cancelled',
                body: `Booking ${booking.bookingCode} cancelled (${refundCalc.tier.replace(/_/g, ' ')}).`,
                link: '/student',
              },
              {
                userId: booking.teacher.userId,
                title: 'Booking Cancelled',
                body: `Booking ${booking.bookingCode} was cancelled by ${user.role.toLowerCase()}.`,
                link: '/teacher',
              },
            ],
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

        await Promise.all([
          invalidateTeacherSlotsCache(result.booking.teacherId),
          invalidateAdminCaches(),
        ]);

        enqueueNotificationEmail({
          to: request.authUser!.email,
          subject: `Booking Cancelled (${result.booking.bookingCode})`,
          text: `Your booking ${result.booking.bookingCode} has been cancelled.`,
        });

        return reply.send(result);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'CANCEL_FAILED';
        if (msg === 'BOOKING_NOT_FOUND') {
          return reply.code(404).send({ code: msg, message: 'Booking not found.' });
        }
        if (msg === 'FORBIDDEN') {
          return reply.code(403).send({ code: msg, message: 'Access denied.' });
        }
        if (msg === 'CANNOT_CANCEL_CURRENT_STATUS') {
          return reply.code(400).send({
            code: msg,
            message: 'Only pending or confirmed bookings can be cancelled.',
          });
        }
        throw err;
      }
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

      const booking = await prismaRead.booking.findUnique({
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

      const note = await prismaWrite.sessionNote.upsert({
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

      enqueueAuditLog({
        actorId: request.authUser!.id,
        actorRole: request.authUser!.role,
        action: 'SESSION_NOTE_SAVED',
        targetType: 'SessionNote',
        targetId: note.id,
        ipAddress: request.ip,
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

      const booking = await prismaRead.booking.findUnique({
        where: { id },
        include: { student: true, teacher: { select: { userId: true } }, review: true },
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

      const review = await prismaWrite.$transaction(async (tx) => {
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

      await invalidateTeacherCaches(booking.teacherId);
      if (booking.teacher?.userId) {
        enqueueNotificationFanout([
          {
            userId: booking.teacher.userId,
            title: 'New Verified Student Review',
            body: `You received a ${parsed.data.rating}★ review for booking ${booking.bookingCode}.`,
            link: '/teacher',
          },
        ]);
      }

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
      const booking = await prismaRead.booking.findUnique({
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
      if (!['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(booking.status)) {
        return reply.code(400).send({
          code: 'CANNOT_DISPUTE_STATUS',
          message: 'Disputes can only be opened on paid or completed sessions.',
        });
      }
      if (booking.dispute) {
        return reply.code(409).send({ code: 'DISPUTE_EXISTS', message: 'Dispute already opened.' });
      }

      const dispute = await prismaWrite.$transaction(async (tx) => {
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

      await invalidateAdminCaches();
      return reply.code(201).send({ dispute });
    },
  );

  app.get(
    '/api/v1/bookings/:id/messages',
    { preHandler: requireAuth },
    async (request, reply) => {
      const { id } = request.params as { id: string };
      const user = request.authUser!;
      const booking = await prismaRead.booking.findUnique({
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

      const messages = await prismaRead.classroomMessage.findMany({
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
      const booking = await prismaRead.booking.findUnique({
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

      const message = await prismaWrite.classroomMessage.create({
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
