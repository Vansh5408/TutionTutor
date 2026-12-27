import { z } from 'zod';
import {
  CURRENCY_CODES,
  TEACHING_MODES,
} from '../constants/domain.js';

export const availabilityRuleSchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1410),
    endMinute: z.number().int().min(30).max(1440),
    isActive: z.boolean().default(true),
  })
  .strict()
  .refine((v) => v.endMinute - v.startMinute >= 30, {
    message: 'Availability window must be at least 30 minutes',
  });

export const availabilityExceptionSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD date format'),
    isUnavailable: z.boolean().default(true),
    startMinute: z.number().int().min(0).max(1410).optional(),
    endMinute: z.number().int().min(30).max(1440).optional(),
    reason: z.string().trim().max(160).optional(),
  })
  .strict()
  .refine(
    (v) =>
      (v.startMinute === undefined && v.endMinute === undefined) ||
      (v.startMinute !== undefined &&
        v.endMinute !== undefined &&
        v.endMinute - v.startMinute >= 30),
    {
      message: 'When specifying custom hours, endMinute must exceed startMinute by at least 30 minutes',
    },
  );

export const teacherProfileUpdateSchema = z
  .object({
    headline: z.string().trim().min(10).max(140),
    bio: z.string().trim().min(30).max(2000),
    qualifications: z.string().trim().min(4).max(300),
    yearsExperience: z.number().int().min(0).max(60),
    hourlyRateMinor: z.number().int().min(1000).max(5000000),
    currency: z.enum(CURRENCY_CODES).default('INR'),
    teachingMode: z.enum(TEACHING_MODES),
    city: z.string().trim().min(2).max(80),
    locality: z.string().trim().max(120).optional(),
    serviceRadiusKm: z.number().int().min(1).max(100).default(10),
    pack5DiscountBps: z.number().int().min(0).max(3500).default(800),
    pack10DiscountBps: z.number().int().min(0).max(4500).default(1500),
    instantBook: z.boolean().default(true),
    languages: z.array(z.string().trim().min(2).max(30)).min(1).max(8),
    subjects: z
      .array(
        z.object({
          subjectId: z.string().min(1),
          gradeLevels: z.array(z.string().trim().min(1).max(40)).min(1).max(10),
        }),
      )
      .min(1)
      .max(12),
  })
  .strict();

export const teacherSearchQuerySchema = z.object({
  q: z.string().trim().max(100).optional(),
  subjectId: z.string().optional(),
  mode: z.enum(TEACHING_MODES).optional(),
  city: z.string().trim().max(80).optional(),
  minRateMinor: z.coerce.number().int().min(0).optional(),
  maxRateMinor: z.coerce.number().int().min(0).optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  verifiedOnly: z.preprocess((v) => {
    if (v === 'false' || v === '0') return false;
    if (v === 'true' || v === '1') return true;
    return v;
  }, z.boolean().optional()),
  sortBy: z.enum(['rating', 'price_asc', 'price_desc', 'experience']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export type TeacherProfileUpdateInput = z.infer<typeof teacherProfileUpdateSchema>;
export type AvailabilityRuleInput = z.infer<typeof availabilityRuleSchema>;
export type TeacherSearchQuery = z.infer<typeof teacherSearchQuerySchema>;
