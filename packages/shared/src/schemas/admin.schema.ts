import { z } from 'zod';
import {
  ACCOUNT_STATUSES,
  BOOKING_STATUSES,
  USER_ROLES,
} from '../constants/domain.js';

export const adminKycDecisionSchema = z
  .object({
    status: z.enum(['APPROVED', 'REJECTED']),
    notes: z.string().trim().max(500).optional(),
    isFeatured: z.boolean().optional(),
  })
  .strict();

export const adminUserUpdateSchema = z
  .object({
    role: z.enum(USER_ROLES).optional(),
    status: z.enum(ACCOUNT_STATUSES).optional(),
    reason: z.string().trim().min(3).max(300).optional(),
  })
  .strict();

export const adminBookingOverrideSchema = z
  .object({
    action: z.enum(['RELEASE_ESCROW', 'REFUND_STUDENT', 'CANCEL_BOOKING', 'MARK_COMPLETED']),
    reason: z.string().trim().min(5).max(400),
    refundMinor: z.number().int().min(0).optional(),
    targetStatus: z.enum(BOOKING_STATUSES).optional(),
  })
  .strict();

export const payoutRequestSchema = z
  .object({
    amountMinor: z.number().int().min(10000),
    destinationType: z.enum(['UPI', 'BANK_TRANSFER']),
    destinationAccount: z.string().trim().min(4).max(120),
  })
  .strict();

export const adminPayoutDecisionSchema = z
  .object({
    status: z.enum(['APPROVED', 'PAID', 'REJECTED']),
    referenceId: z.string().trim().max(120).optional(),
    notes: z.string().trim().max(300).optional(),
  })
  .strict();

export const adminDisputeResolveSchema = z
  .object({
    resolution: z.enum(['RESOLVED_REFUND', 'RESOLVED_RELEASE', 'RESOLVED_SPLIT']),
    resolutionNotes: z.string().trim().min(5).max(800),
    studentRefundMinor: z.number().int().min(0).optional(),
  })
  .strict();

export const adminPlatformSettingsSchema = z
  .object({
    platformCommissionBps: z.number().int().min(0).max(5000),
    fullRefundHours: z.number().int().min(1).max(72),
    partialRefundMinHours: z.number().int().min(0).max(48),
    partialRefundFeeBps: z.number().int().min(0).max(10000),
    maintenanceBanner: z.string().trim().max(240).optional().nullable(),
  })
  .strict()
  .refine((v) => v.partialRefundMinHours <= v.fullRefundHours, {
    message: 'Partial refund cutoff cannot exceed full refund hours',
  });

export const adminPromoSchema = z
  .object({
    code: z.string().trim().toUpperCase().min(3).max(24).regex(/^[A-Z0-9_-]+$/),
    discountType: z.enum(['PERCENT', 'FLAT']),
    value: z.number().int().min(1),
    maxDiscountMinor: z.number().int().min(0).optional(),
    minOrderMinor: z.number().int().min(0).default(0),
    maxUses: z.number().int().min(1).max(100000).default(500),
    expiresAt: z.string().datetime({ offset: true }).optional(),
  })
  .strict();

export const adminSubjectSchema = z
  .object({
    name: z.string().trim().min(2).max(60),
    category: z.string().trim().min(2).max(60),
    slug: z.string().trim().toLowerCase().min(2).max(60).regex(/^[a-z0-9-]+$/),
  })
  .strict();
