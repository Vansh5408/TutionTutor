import {
  CurrencyCode,
  DEFAULT_POLICY,
} from '../constants/domain.js';

export interface QuoteInput {
  hourlyRateMinor: number;
  durationMinutes: number;
  sessionCount?: number;
  packDiscountBps?: number;
  promoType?: 'PERCENT' | 'FLAT';
  promoValue?: number;
  promoMaxDiscountMinor?: number;
  commissionBps?: number;
}

export interface QuoteBreakdown {
  baseTuitionMinor: number;
  packDiscountMinor: number;
  promoDiscountMinor: number;
  studentTotalMinor: number;
  platformCommissionMinor: number;
  teacherNetMinor: number;
  effectiveHourlyMinor: number;
  commissionBps: number;
}

export function calculateBookingQuote(input: QuoteInput): QuoteBreakdown {
  if (
    !Number.isFinite(input.hourlyRateMinor) ||
    !Number.isFinite(input.durationMinutes) ||
    input.hourlyRateMinor < 0 ||
    input.durationMinutes <= 0
  ) {
    throw new Error('Hourly rate and duration must be positive.');
  }

  const rawSessions = input.sessionCount ?? 1;
  if (!Number.isFinite(rawSessions) || rawSessions < 1) {
    throw new Error('Session count must be at least 1.');
  }
  const sessionCount = Math.floor(rawSessions);

  const rawCommission = input.commissionBps ?? DEFAULT_POLICY.platformCommissionBps;
  const commissionBps = Number.isFinite(rawCommission)
    ? Math.min(5000, Math.max(0, Math.round(rawCommission)))
    : DEFAULT_POLICY.platformCommissionBps;

  const baseTuitionMinor = Math.round(
    (input.hourlyRateMinor * input.durationMinutes * sessionCount) / 60,
  );

  const rawPackBps = input.packDiscountBps ?? 0;
  const packBps = Number.isFinite(rawPackBps)
    ? Math.min(5000, Math.max(0, Math.round(rawPackBps)))
    : 0;
  const packDiscountMinor = Math.round((baseTuitionMinor * packBps) / 10000);
  const afterPackMinor = Math.max(0, baseTuitionMinor - packDiscountMinor);

  let promoDiscountMinor = 0;
  if (
    input.promoType &&
    input.promoValue !== undefined &&
    Number.isFinite(input.promoValue) &&
    input.promoValue > 0
  ) {
    if (input.promoType === 'PERCENT') {
      const pctBps = Math.min(9000, Math.max(0, Math.round(input.promoValue * 100)));
      promoDiscountMinor = Math.round((afterPackMinor * pctBps) / 10000);
    } else {
      promoDiscountMinor = Math.min(afterPackMinor, Math.round(input.promoValue));
    }
    if (
      input.promoMaxDiscountMinor !== undefined &&
      Number.isFinite(input.promoMaxDiscountMinor) &&
      input.promoMaxDiscountMinor > 0
    ) {
      promoDiscountMinor = Math.min(
        promoDiscountMinor,
        Math.round(input.promoMaxDiscountMinor),
      );
    }
    promoDiscountMinor = Math.min(afterPackMinor, Math.max(0, promoDiscountMinor));
  }

  const studentTotalMinor = Math.max(0, afterPackMinor - promoDiscountMinor);
  const platformCommissionMinor = Math.round(
    (studentTotalMinor * commissionBps) / 10000,
  );
  const teacherNetMinor = Math.max(0, studentTotalMinor - platformCommissionMinor);

  const totalHours = (input.durationMinutes * sessionCount) / 60;
  const effectiveHourlyMinor =
    totalHours > 0 ? Math.round(studentTotalMinor / totalHours) : studentTotalMinor;

  return {
    baseTuitionMinor,
    packDiscountMinor,
    promoDiscountMinor,
    studentTotalMinor,
    platformCommissionMinor,
    teacherNetMinor,
    effectiveHourlyMinor,
    commissionBps,
  };
}

export interface RefundCalculationInput {
  totalPaidMinor: number;
  hoursUntilStart: number;
  cancelledBy: 'STUDENT' | 'TEACHER' | 'ADMIN';
  fullRefundHours?: number;
  partialRefundMinHours?: number;
  partialRefundFeeBps?: number;
  commissionBps?: number;
}

export interface RefundCalculationResult {
  tier: 'FULL_REFUND' | 'PARTIAL_REFUND' | 'NO_REFUND';
  studentRefundMinor: number;
  retainedMinor: number;
  teacherCompensationMinor: number;
  platformFeeMinor: number;
}

export function calculateCancellationRefund(
  input: RefundCalculationInput,
): RefundCalculationResult {
  const totalPaidMinor = Number.isFinite(input.totalPaidMinor)
    ? Math.max(0, Math.round(input.totalPaidMinor))
    : 0;
  const hoursUntilStart = Number.isFinite(input.hoursUntilStart)
    ? input.hoursUntilStart
    : -1;
  const fullRefundHours =
    input.fullRefundHours ?? DEFAULT_POLICY.fullRefundHours;
  const partialRefundMinHours =
    input.partialRefundMinHours ?? DEFAULT_POLICY.partialRefundMinHours;
  const partialRefundFeeBps = Math.min(
    10000,
    Math.max(0, input.partialRefundFeeBps ?? DEFAULT_POLICY.partialRefundFeeBps),
  );
  const commissionBps = Math.min(
    5000,
    Math.max(0, input.commissionBps ?? DEFAULT_POLICY.platformCommissionBps),
  );

  if (
    input.cancelledBy === 'TEACHER' ||
    input.cancelledBy === 'ADMIN' ||
    hoursUntilStart >= fullRefundHours
  ) {
    return {
      tier: 'FULL_REFUND',
      studentRefundMinor: totalPaidMinor,
      retainedMinor: 0,
      teacherCompensationMinor: 0,
      platformFeeMinor: 0,
    };
  }

  if (hoursUntilStart >= partialRefundMinHours) {
    const retainedMinor = Math.round(
      (totalPaidMinor * partialRefundFeeBps) / 10000,
    );
    const studentRefundMinor = Math.max(0, totalPaidMinor - retainedMinor);
    const platformFeeMinor = Math.round((retainedMinor * commissionBps) / 10000);
    const teacherCompensationMinor = Math.max(0, retainedMinor - platformFeeMinor);

    return {
      tier: 'PARTIAL_REFUND',
      studentRefundMinor,
      retainedMinor,
      teacherCompensationMinor,
      platformFeeMinor,
    };
  }

  const platformFeeMinor = Math.round(
    (totalPaidMinor * commissionBps) / 10000,
  );
  const teacherCompensationMinor = Math.max(
    0,
    totalPaidMinor - platformFeeMinor,
  );

  return {
    tier: 'NO_REFUND',
    studentRefundMinor: 0,
    retainedMinor: totalPaidMinor,
    teacherCompensationMinor,
    platformFeeMinor,
  };
}

export function convertMinorCurrency(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
): number {
  if (!Number.isFinite(amountMinor) || amountMinor < 0) {
    throw new Error('Amount must be a non-negative finite number.');
  }
  if (from === to) return Math.round(amountMinor);
  if (from === 'INR' && to === 'USD') {
    return Math.round(amountMinor * DEFAULT_POLICY.usdPerInrRate);
  }
  return Math.round(amountMinor * DEFAULT_POLICY.inrPerUsdRate);
}

export function formatMoney(
  amountMinor: number,
  currency: CurrencyCode = 'INR',
  options?: { compact?: boolean },
): string {
  const major = amountMinor / 100;
  const locale = currency === 'INR' ? 'en-IN' : 'en-US';
  const showDecimals = options?.compact ? major % 1 !== 0 : true;

  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: showDecimals ? 2 : 0,
    maximumFractionDigits: showDecimals ? 2 : 0,
  }).format(major);
}
