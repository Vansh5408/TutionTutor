import crypto from 'node:crypto';
import type { CurrencyCode, PaymentProvider } from '@prisma/client';
import { convertMinorCurrency } from '@tutorpulse/shared';
import { prisma } from '../lib/prisma.js';
import { env } from '../config/env.js';
import {
  generateOtpCode,
  sha256Hex,
  timingSafeEqualString,
} from '../lib/crypto.js';
import { writeAuditLog } from '../lib/audit.js';

export interface PaymentIntentInput {
  bookingId: string;
  amountMinor: number;
  currency: CurrencyCode;
  paymentMethod: string;
  sandboxOutcome?: 'SUCCEED' | 'FAIL';
}

export interface PaymentIntentResult {
  status: 'SUCCEEDED' | 'FAILED' | 'REQUIRES_ACTION';
  providerOrderId: string;
  providerPaymentId?: string;
  checkoutUrl?: string;
  clientSecret?: string;
  message: string;
}

export interface PaymentAdapter {
  readonly provider: PaymentProvider;
  chargeOrCreateOrder(input: PaymentIntentInput): Promise<PaymentIntentResult>;
}

class SandboxEscrowAdapter implements PaymentAdapter {
  readonly provider: PaymentProvider = 'SANDBOX';

  async chargeOrCreateOrder(
    input: PaymentIntentInput,
  ): Promise<PaymentIntentResult> {
    const orderId = `sbx_ord_${crypto.randomBytes(6).toString('hex')}`;
    if (input.sandboxOutcome === 'FAIL') {
      return {
        status: 'FAILED',
        providerOrderId: orderId,
        message: 'Simulated sandbox payment declined.',
      };
    }

    return {
      status: 'SUCCEEDED',
      providerOrderId: orderId,
      providerPaymentId: `sbx_pay_${crypto.randomBytes(8).toString('hex')}`,
      message: 'Payment captured into TutorPulse Sandbox Escrow.',
    };
  }
}

class RazorpayAdapter implements PaymentAdapter {
  readonly provider: PaymentProvider = 'RAZORPAY';

  async chargeOrCreateOrder(
    input: PaymentIntentInput,
  ): Promise<PaymentIntentResult> {
    if (!env.RAZORPAY_KEY_ID || !env.RAZORPAY_KEY_SECRET) {
      // Safe fallback to sandbox simulation if merchant keys are not filled yet
      return new SandboxEscrowAdapter().chargeOrCreateOrder(input);
    }

    const auth = Buffer.from(
      `${env.RAZORPAY_KEY_ID}:${env.RAZORPAY_KEY_SECRET}`,
    ).toString('base64');
    const resp = await fetch('https://api.razorpay.com/v1/orders', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        amount: input.amountMinor,
        currency: input.currency,
        receipt: input.bookingId,
      }),
    });

    if (!resp.ok) {
      throw new Error(`Razorpay order creation failed (${resp.status})`);
    }
    const data = (await resp.json()) as { id: string };
    return {
      status: 'REQUIRES_ACTION',
      providerOrderId: data.id,
      message: 'Razorpay order created. Complete payment via Razorpay Checkout.',
    };
  }
}

class StripeAdapter implements PaymentAdapter {
  readonly provider: PaymentProvider = 'STRIPE';

  async chargeOrCreateOrder(
    input: PaymentIntentInput,
  ): Promise<PaymentIntentResult> {
    if (!env.STRIPE_SECRET_KEY) {
      return new SandboxEscrowAdapter().chargeOrCreateOrder(input);
    }

    const params = new URLSearchParams({
      amount: String(input.amountMinor),
      currency: input.currency.toLowerCase(),
      'metadata[bookingId]': input.bookingId,
      'automatic_payment_methods[enabled]': 'true',
    });

    const resp = await fetch('https://api.stripe.com/v1/payment_intents', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: params.toString(),
    });

    if (!resp.ok) {
      throw new Error(`Stripe PaymentIntent creation failed (${resp.status})`);
    }
    const data = (await resp.json()) as { id: string; client_secret: string };
    return {
      status: 'REQUIRES_ACTION',
      providerOrderId: data.id,
      clientSecret: data.client_secret,
      message: 'Stripe PaymentIntent initialized.',
    };
  }
}

export function getPaymentAdapter(provider: PaymentProvider): PaymentAdapter {
  switch (provider) {
    case 'RAZORPAY':
      return new RazorpayAdapter();
    case 'STRIPE':
      return new StripeAdapter();
    case 'SANDBOX':
    default:
      return new SandboxEscrowAdapter();
  }
}

export function verifyRazorpayWebhookSignature(
  rawBody: string,
  signature: string,
): boolean {
  if (!env.RAZORPAY_WEBHOOK_SECRET || !signature) return false;
  const expected = crypto
    .createHmac('sha256', env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBody, 'utf8')
    .digest('hex');
  return timingSafeEqualString(expected, signature);
}

export function verifyStripeWebhookSignature(
  rawBody: string,
  stripeSigHeader: string,
): boolean {
  if (!env.STRIPE_WEBHOOK_SECRET || !stripeSigHeader) return false;
  const parts = Object.fromEntries(
    stripeSigHeader.split(',').map((kv) => {
      const [k, v] = kv.split('=');
      return [k?.trim(), v?.trim()];
    }),
  );
  const timestamp = parts['t'];
  const v1 = parts['v1'];
  if (!timestamp || !v1) return false;

  const ageSeconds = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (Number.isNaN(ageSeconds) || ageSeconds > 300) return false;

  const signedPayload = `${timestamp}.${rawBody}`;
  const expected = crypto
    .createHmac('sha256', env.STRIPE_WEBHOOK_SECRET)
    .update(signedPayload, 'utf8')
    .digest('hex');
  return timingSafeEqualString(expected, v1);
}

export async function finalizeConfirmedBookingEscrow(params: {
  bookingId: string;
  payerUserId: string;
  provider: PaymentProvider;
  providerOrderId: string;
  providerPaymentId: string;
  paymentMethod: string;
  idempotencyKey: string;
  useWalletBalance: boolean;
  ipAddress?: string;
  userAgent?: string;
}) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${params.bookingId} FOR UPDATE`;

    const booking = await tx.booking.findUnique({
      where: { id: params.bookingId },
      include: {
        student: true,
        teacher: { include: { user: true } },
        subject: true,
      },
    });

    if (!booking) throw new Error('BOOKING_NOT_FOUND');
    if (booking.student.userId !== params.payerUserId) {
      throw new Error('FORBIDDEN_BOOKING');
    }
    if (booking.status !== 'PENDING_PAYMENT') {
      throw new Error('BOOKING_NOT_PAYABLE');
    }

    let walletDebitedMinor = 0;
    let walletCurrency: CurrencyCode = booking.currency;
    let bookingCurrencyDebitMinor = 0;
    if (params.useWalletBalance && booking.totalPaidMinor > 0) {
      const wallet = await tx.wallet.upsert({
        where: { userId: params.payerUserId },
        update: {},
        create: { userId: params.payerUserId, currency: booking.currency },
      });
      walletCurrency = wallet.currency;

      const requiredInWalletCurrency = convertMinorCurrency(
        booking.totalPaidMinor,
        booking.currency,
        wallet.currency,
      );
      const candidateDebit = Math.min(wallet.availableMinor, requiredInWalletCurrency);
      if (candidateDebit > 0) {
        const debited = await tx.wallet.updateMany({
          where: { id: wallet.id, availableMinor: { gte: candidateDebit } },
          data: { availableMinor: { decrement: candidateDebit } },
        });
        if (debited.count > 0) {
          walletDebitedMinor = candidateDebit;
          bookingCurrencyDebitMinor = convertMinorCurrency(
            candidateDebit,
            wallet.currency,
            booking.currency,
          );
          await tx.ledgerEntry.create({
            data: {
              walletId: wallet.id,
              bookingId: booking.id,
              entryType: 'BOOKING_PAYMENT',
              direction: 'DEBIT',
              amountMinor: walletDebitedMinor,
              currency: wallet.currency,
              description: `Wallet applied for booking ${booking.bookingCode}`,
            },
          });
        }
      }
    }

    const teacherWallet = await tx.wallet.upsert({
      where: { userId: booking.teacher.userId },
      update: {},
      create: {
        userId: booking.teacher.userId,
        currency: booking.currency,
      },
    });

    const teacherNetInWalletCurrency = convertMinorCurrency(
      booking.teacherNetMinor,
      booking.currency,
      teacherWallet.currency,
    );

    await tx.wallet.update({
      where: { id: teacherWallet.id },
      data: { pendingEscrowMinor: { increment: teacherNetInWalletCurrency } },
    });

    await tx.ledgerEntry.create({
      data: {
        walletId: teacherWallet.id,
        bookingId: booking.id,
        entryType: 'ESCROW_HOLD',
        direction: 'CREDIT',
        amountMinor: teacherNetInWalletCurrency,
        currency: teacherWallet.currency,
        description: `Escrow held for ${booking.bookingCode} (${booking.subject.name})`,
      },
    });

    const paymentTx = await tx.paymentTransaction.create({
      data: {
        bookingId: booking.id,
        userId: params.payerUserId,
        provider: params.provider,
        providerOrderId: params.providerOrderId,
        providerPaymentId: params.providerPaymentId,
        paymentMethod: params.paymentMethod,
        amountMinor: booking.totalPaidMinor,
        currency: booking.currency,
        status: 'CAPTURED_IN_ESCROW',
        idempotencyKey: params.idempotencyKey,
        metadata: {
          walletDebitedMinor,
          walletCurrency,
          bookingCurrencyDebitMinor,
        },
      },
    });

    const updatedBooking = await tx.booking.update({
      where: { id: booking.id },
      data: {
        status: 'CONFIRMED',
        escrowStatus: 'HELD_IN_ESCROW',
      },
    });

    if (booking.mode === 'IN_PERSON') {
      const startOtp = generateOtpCode();
      const endOtp = generateOtpCode();
      const expiry = new Date(booking.endTime.getTime() + 6 * 60 * 60 * 1000);
      const preview = env.NODE_ENV !== 'production' || !env.SMTP_HOST;

      await tx.bookingOtp.createMany({
        data: [
          {
            bookingId: booking.id,
            otpType: 'START',
            codeHash: sha256Hex(startOtp),
            devPreviewCode: preview ? startOtp : null,
            expiresAt: expiry,
          },
          {
            bookingId: booking.id,
            otpType: 'END',
            codeHash: sha256Hex(endOtp),
            devPreviewCode: preview ? endOtp : null,
            expiresAt: expiry,
          },
        ],
      });
    }

    await tx.notification.createMany({
      data: [
        {
          userId: booking.student.userId,
          title: 'Booking Confirmed',
          body: `Your ${booking.durationMinutes}-min ${booking.subject.name} session (${booking.bookingCode}) is confirmed.`,
          link: '/student',
        },
        {
          userId: booking.teacher.userId,
          title: 'New Paid Booking',
          body: `New ${booking.durationMinutes}-min ${booking.mode} session booked (${booking.bookingCode}).`,
          link: '/teacher',
        },
      ],
    });

    await writeAuditLog(tx, {
      actorId: params.payerUserId,
      actorRole: 'STUDENT',
      action: 'BOOKING_PAID_ESCROW',
      targetType: 'Booking',
      targetId: booking.id,
      ipAddress: params.ipAddress,
      userAgent: params.userAgent,
      metadata: {
        amountMinor: booking.totalPaidMinor,
        provider: params.provider,
        walletDebitedMinor,
      },
    });

    return { booking: updatedBooking, paymentTransaction: paymentTx };
  });
}

export async function releaseEscrowOnCompletionTx(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  params: {
    bookingId: string;
    actorId: string;
    actorRole: string;
    ipAddress?: string;
    userAgent?: string;
  },
) {
  await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${params.bookingId} FOR UPDATE`;

  const booking = await tx.booking.findUnique({
    where: { id: params.bookingId },
    include: { teacher: true, student: true },
  });

  if (!booking) throw new Error('BOOKING_NOT_FOUND');
  if (booking.escrowStatus !== 'HELD_IN_ESCROW') {
    throw new Error('ESCROW_NOT_HELD');
  }

  const teacherWallet = await tx.wallet.upsert({
    where: { userId: booking.teacher.userId },
    update: {},
    create: { userId: booking.teacher.userId, currency: booking.currency },
  });

  const teacherNetInWalletCurrency = convertMinorCurrency(
    booking.teacherNetMinor,
    booking.currency,
    teacherWallet.currency,
  );
  const commissionInWalletCurrency = convertMinorCurrency(
    booking.platformCommissionMinor,
    booking.currency,
    teacherWallet.currency,
  );

  const decrementPending = Math.min(
    teacherWallet.pendingEscrowMinor,
    teacherNetInWalletCurrency,
  );

  await tx.wallet.update({
    where: { id: teacherWallet.id },
    data: {
      pendingEscrowMinor: { decrement: decrementPending },
      availableMinor: { increment: teacherNetInWalletCurrency },
    },
  });

  await tx.ledgerEntry.createMany({
    data: [
      {
        walletId: teacherWallet.id,
        bookingId: booking.id,
        entryType: 'ESCROW_RELEASE',
        direction: 'CREDIT',
        amountMinor: teacherNetInWalletCurrency,
        currency: teacherWallet.currency,
        description: `Session payout released for ${booking.bookingCode}`,
      },
      {
        walletId: teacherWallet.id,
        bookingId: booking.id,
        entryType: 'PLATFORM_COMMISSION',
        direction: 'DEBIT',
        amountMinor: commissionInWalletCurrency,
        currency: teacherWallet.currency,
        description: `Platform commission for ${booking.bookingCode}`,
      },
    ],
  });

  const hoursDelivered = (booking.durationMinutes * booking.sessionCount) / 60;
  await tx.teacherProfile.update({
    where: { id: booking.teacherId },
    data: { totalCompletedHours: { increment: hoursDelivered } },
  });

  const updated = await tx.booking.update({
    where: { id: booking.id },
    data: {
      status: 'COMPLETED',
      escrowStatus: 'RELEASED_TO_TEACHER',
      completedAt: new Date(),
    },
  });

  await tx.notification.create({
    data: {
      userId: booking.teacher.userId,
      title: 'Escrow Released to Wallet',
      body: `Earnings for ${booking.bookingCode} are now available for payout.`,
      link: '/teacher',
    },
  });

  await writeAuditLog(tx, {
    actorId: params.actorId,
    actorRole: params.actorRole,
    action: 'ESCROW_RELEASED',
    targetType: 'Booking',
    targetId: booking.id,
    ipAddress: params.ipAddress,
    userAgent: params.userAgent,
    metadata: {
      teacherNetMinor: booking.teacherNetMinor,
      commissionMinor: booking.platformCommissionMinor,
    },
  });

  return updated;
}

export async function releaseEscrowOnCompletion(params: {
  bookingId: string;
  actorId: string;
  actorRole: string;
  ipAddress?: string;
  userAgent?: string;
}) {
  return prisma.$transaction((tx) => releaseEscrowOnCompletionTx(tx, params));
}
