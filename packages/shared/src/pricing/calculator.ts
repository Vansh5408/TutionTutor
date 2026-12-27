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
  const sessionCount = Math.max(1, Math.floor(input.sessionCount ?? 1));
  const commissionBps = input.commissionBps ?? DEFAULT_POLICY.platformCommissionBps;

  if (input.hourlyRateMinor < 0 || input.durationMinutes <= 0) {
    throw new Error('Hourly rate and duration must be positive.');
  }

  const baseTuitionMinor = Math.round(
    (input.hourlyRateMinor * input.durationMinutes * sessionCount) / 60,
  );

  const packBps = Math.min(5000, Math.max(0, input.packDiscountBps ?? 0));
  const packDiscountMinor = Math.round((baseTuitionMinor * packBps) / 10000);
  const afterPackMinor = Math.max(0, baseTuitionMinor - packDiscountMinor);

  let promoDiscountMinor = 0;
  if (input.promoType && input.promoValue && input.promoValue > 0) {
    if (input.promoType === 'PERCENT') {
      const pctBps = Math.min(9000, Math.round(input.promoValue * 100));
      promoDiscountMinor = Math.round((afterPackMinor * pctBps) / 10000);
    } else {
      promoDiscountMinor = Math.min(afterPackMinor, Math.round(input.promoValue));
    }
    if (
      input.promoMaxDiscountMinor !== undefined &&
      input.promoMaxDiscountMinor > 0
    ) {
      promoDiscountMinor = Math.min(
        promoDiscountMinor,
        input.promoMaxDiscountMinor,
      );
    }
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
  const fullRefundHours =
    input.fullRefundHours ?? DEFAULT_POLICY.fullRefundHours;
  const partialRefundMinHours =
    input.partialRefundMinHours ?? DEFAULT_POLICY.partialRefundMinHours;
  const partialRefundFeeBps =
    input.partialRefundFeeBps ?? DEFAULT_POLICY.partialRefundFeeBps;
  const commissionBps =
    input.commissionBps ?? DEFAULT_POLICY.platformCommissionBps;

  if (
    input.cancelledBy === 'TEACHER' ||
    input.cancelledBy === 'ADMIN' ||
    input.hoursUntilStart >= fullRefundHours
  ) {
    return {
      tier: 'FULL_REFUND',
      studentRefundMinor: input.totalPaidMinor,
      retainedMinor: 0,
      teacherCompensationMinor: 0,
      platformFeeMinor: 0,
    };
  }

  if (input.hoursUntilStart >= partialRefundMinHours) {
    const retainedMinor = Math.round(
      (input.totalPaidMinor * partialRefundFeeBps) / 10000,
    );
    const studentRefundMinor = Math.max(0, input.totalPaidMinor - retainedMinor);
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
    (input.totalPaidMinor * commissionBps) / 10000,
  );
  const teacherCompensationMinor = Math.max(
    0,
    input.totalPaidMinor - platformFeeMinor,
  );

  return {
    tier: 'NO_REFUND',
    studentRefundMinor: 0,
    retainedMinor: input.totalPaidMinor,
    teacherCompensationMinor,
    platformFeeMinor,
  };
}

export function convertMinorCurrency(
  amountMinor: number,
  from: CurrencyCode,
  to: CurrencyCode,
): number {
  if (from === to) return amountMinor;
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
