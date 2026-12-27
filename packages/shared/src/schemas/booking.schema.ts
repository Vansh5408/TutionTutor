import { z } from 'zod';
import {
  ALLOWED_DURATIONS_MINUTES,
  BOOKING_MODES,
  CURRENCY_CODES,
  PAYMENT_PROVIDERS,
} from '../constants/domain.js';

export const createBookingSchema = z
  .object({
    teacherId: z.string().min(1),
    subjectId: z.string().min(1),
    startTime: z.string().datetime({ offset: true }),
    durationMinutes: z.number().int().refine(
      (val) => (ALLOWED_DURATIONS_MINUTES as readonly number[]).includes(val),
      'Duration must be 30, 60, 90, 120, or 180 minutes',
    ),
    mode: z.enum(BOOKING_MODES),
    sessionCount: z.number().int().refine(
      (val) => [1, 5, 10].includes(val),
      'Session pack must be 1, 5, or 10 hours/sessions',
    ).default(1),
    promoCode: z.string().trim().toUpperCase().max(32).optional(),
    currency: z.enum(CURRENCY_CODES).default('INR'),
    addressLine: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    studentNotes: z.string().trim().max(600).optional(),
  })
  .strict()
  .refine(
    (data) => data.mode !== 'IN_PERSON' || (Boolean(data.addressLine) && Boolean(data.city)),
    {
      message: 'Address and city are required for in-person home tuition',
      path: ['addressLine'],
    },
  );

export const checkoutBookingSchema = z
  .object({
    provider: z.enum(PAYMENT_PROVIDERS).default('SANDBOX'),
    paymentMethod: z.enum(['UPI', 'CARD', 'WALLET']).default('UPI'),
    useWalletBalance: z.boolean().default(false),
    sandboxOutcome: z.enum(['SUCCEED', 'FAIL']).default('SUCCEED'),
  })
  .strict();

export const verifyBookingOtpSchema = z
  .object({
    otpType: z.enum(['START', 'END']),
    code: z.string().trim().regex(/^\d{6}$/, 'OTP must be 6 digits'),
  })
  .strict();

export const cancelBookingSchema = z
  .object({
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const sessionNoteSchema = z
  .object({
    summary: z.string().trim().min(5).max(2000),
    homework: z.string().trim().max(2000).optional(),
    resourceLinks: z.array(z.string().url()).max(5).optional(),
  })
  .strict();

export const reviewSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    comment: z.string().trim().min(10).max(800),
  })
  .strict();

export const createDisputeSchema = z
  .object({
    reason: z.string().trim().min(10).max(1200),
  })
  .strict();

export const chatMessageSchema = z
  .object({
    content: z.string().trim().min(1).max(1500),
  })
  .strict();

export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type CheckoutBookingInput = z.infer<typeof checkoutBookingSchema>;
