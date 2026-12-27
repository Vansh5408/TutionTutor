export const USER_ROLES = ['STUDENT', 'TEACHER', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const ACCOUNT_STATUSES = ['ACTIVE', 'SUSPENDED', 'BANNED'] as const;
export type AccountStatus = (typeof ACCOUNT_STATUSES)[number];

export const KYC_STATUSES = ['DRAFT', 'PENDING_REVIEW', 'APPROVED', 'REJECTED'] as const;
export type KycStatus = (typeof KYC_STATUSES)[number];

export const TEACHING_MODES = ['ONLINE', 'IN_PERSON', 'HYBRID'] as const;
export type TeachingMode = (typeof TEACHING_MODES)[number];

export const BOOKING_MODES = ['ONLINE', 'IN_PERSON'] as const;
export type BookingMode = (typeof BOOKING_MODES)[number];

export const BOOKING_STATUSES = [
  'PENDING_PAYMENT',
  'CONFIRMED',
  'IN_PROGRESS',
  'COMPLETED',
  'CANCELLED',
  'DISPUTED',
  'REFUNDED',
] as const;
export type BookingStatus = (typeof BOOKING_STATUSES)[number];

export const ESCROW_STATUSES = [
  'UNPAID',
  'HELD_IN_ESCROW',
  'RELEASED_TO_TEACHER',
  'REFUNDED_TO_STUDENT',
  'PARTIAL_REFUND',
] as const;
export type EscrowStatus = (typeof ESCROW_STATUSES)[number];

export const PAYOUT_STATUSES = ['PENDING', 'APPROVED', 'PAID', 'REJECTED'] as const;
export type PayoutStatus = (typeof PAYOUT_STATUSES)[number];

export const DISPUTE_STATUSES = [
  'OPEN',
  'UNDER_REVIEW',
  'RESOLVED_REFUND',
  'RESOLVED_RELEASE',
  'RESOLVED_SPLIT',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUSES)[number];

export const CURRENCY_CODES = ['INR', 'USD'] as const;
export type CurrencyCode = (typeof CURRENCY_CODES)[number];

export const PAYMENT_PROVIDERS = ['SANDBOX', 'RAZORPAY', 'STRIPE'] as const;
export type PaymentProviderType = (typeof PAYMENT_PROVIDERS)[number];

export const ALLOWED_DURATIONS_MINUTES = [30, 60, 90, 120, 180] as const;
export type AllowedDurationMinutes = (typeof ALLOWED_DURATIONS_MINUTES)[number];

export const ALLOWED_PACK_HOURS = [1, 5, 10] as const;
export type AllowedPackHours = (typeof ALLOWED_PACK_HOURS)[number];

export const DEFAULT_POLICY = {
  platformCommissionBps: 1500, // 15%
  fullRefundHours: 12,
  partialRefundMinHours: 2,
  partialRefundFeeBps: 5000, // 50% fee retained between 2-12h
  usdPerInrRate: 0.012, // Approximate display/sandbox FX ratio
  inrPerUsdRate: 83.5,
} as const;

export const BRAND = {
  name: 'TutorPulse',
  tagline: 'Book verified part-time teachers by the hour — online or at your doorstep.',
} as const;
