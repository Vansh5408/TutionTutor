import { z } from 'zod';
import {
  ALLOWED_DURATIONS_MINUTES,
  BOOKING_MODES,
  CURRENCY_CODES,
  PAYMENT_PROVIDERS,
} from '../constants/domain.js';

const safeHttpUrlSchema = z
  .string()
  .trim()
  .url('Must be a valid URL')
  .refine((value) => {
    try {
      const parsed = new URL(value);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Resource links must use http:// or https://');

export const bookingQuoteSchema = z
  .object({
    teacherId: z.string().min(1),
    subjectId: z.string().min(1).optional(),
    startTime: z.string().datetime({ offset: true }).optional(),
    durationMinutes: z.number().int().refine(
      (val) => (ALLOWED_DURATIONS_MINUTES as readonly number[]).includes(val),
      'Duration must be 30, 60, 90, 120, or 180 minutes',
    ),
    mode: z.enum(BOOKING_MODES).optional(),
    sessionCount: z.number().int().refine(
      (val) => [1, 5, 10].includes(val),
      'Session pack must be 1, 5, or 10 hours/sessions',
    ).default(1),
    promoCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(32)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
    currency: z.enum(CURRENCY_CODES).default('INR'),
    addressLine: z.string().trim().max(240).optional(),
    city: z.string().trim().max(80).optional(),
    studentNotes: z.string().trim().max(600).optional(),
  })
  .strict();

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
    promoCode: z
      .string()
      .trim()
      .toUpperCase()
      .max(32)
      .optional()
      .transform((v) => (v && v.length > 0 ? v : undefined)),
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

export const rescheduleBookingSchema = z
  .object({
    startTime: z.string().datetime({ offset: true }),
    reason: z
      .string()
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(300)
      .optional(),
  })
  .strict();

export const validatePromoSchema = z
  .object({
    code: z.string().trim().toUpperCase().min(2).max(32),
    orderAmountMinor: z.number().int().min(0).optional(),
    teacherId: z.string().min(1).optional(),
    durationMinutes: z
      .number()
      .int()
      .refine(
        (val) => (ALLOWED_DURATIONS_MINUTES as readonly number[]).includes(val),
        'Duration must be 30, 60, 90, 120, or 180 minutes',
      )
      .optional(),
    sessionCount: z
      .number()
      .int()
      .refine((val) => [1, 5, 10].includes(val), 'Session pack must be 1, 5, or 10 hours/sessions')
      .optional(),
    currency: z.enum(CURRENCY_CODES).optional(),
  })
  .strict();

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
    resourceLinks: z.array(safeHttpUrlSchema).max(5).optional(),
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

export type BookingQuoteInput = z.infer<typeof bookingQuoteSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RescheduleBookingInput = z.infer<typeof rescheduleBookingSchema>;
export type ValidatePromoInput = z.infer<typeof validatePromoSchema>;
export type CheckoutBookingInput = z.infer<typeof checkoutBookingSchema>;
