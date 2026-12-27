import { describe, expect, it } from 'vitest';
import {
  calculateBookingQuote,
  calculateCancellationRefund,
  convertMinorCurrency,
  formatMoney,
  maskContactDetails,
} from '../src/index.js';

describe('TutorPulse Shared Pricing & Security Engine', () => {
  it('computes flexible fractional hourly pricing and 15% commission accurately', () => {
    const quote = calculateBookingQuote({
      hourlyRateMinor: 60000, // ₹600.00/hr
      durationMinutes: 90, // 1.5h -> ₹900.00
      sessionCount: 1,
      commissionBps: 1500, // 15%
    });

    expect(quote.baseTuitionMinor).toBe(90000);
    expect(quote.studentTotalMinor).toBe(90000);
    expect(quote.platformCommissionMinor).toBe(13500);
    expect(quote.teacherNetMinor).toBe(76500);
    expect(quote.effectiveHourlyMinor).toBe(60000);
  });

  it('computes 30-minute and 180-minute durations accurately', () => {
    const halfHour = calculateBookingQuote({
      hourlyRateMinor: 85000,
      durationMinutes: 30,
      sessionCount: 1,
    });
    expect(halfHour.baseTuitionMinor).toBe(42500);
    expect(halfHour.platformCommissionMinor + halfHour.teacherNetMinor).toBe(
      halfHour.studentTotalMinor,
    );

    const threeHours = calculateBookingQuote({
      hourlyRateMinor: 85000,
      durationMinutes: 180,
      sessionCount: 5,
      packDiscountBps: 800,
    });
    expect(threeHours.baseTuitionMinor).toBe(1275000);
    expect(threeHours.packDiscountMinor).toBe(102000);
    expect(threeHours.studentTotalMinor).toBe(1173000);
  });

  it('applies multi-hour pack and promo discount caps safely without negative totals', () => {
    const quote = calculateBookingQuote({
      hourlyRateMinor: 50000,
      durationMinutes: 60,
      sessionCount: 10, // ₹5,000
      packDiscountBps: 1500, // 15% -> -₹750 -> ₹4,250
      promoType: 'PERCENT',
      promoValue: 10, // 10% -> -₹425 -> ₹3,825
      promoMaxDiscountMinor: 50000,
    });

    expect(quote.baseTuitionMinor).toBe(500000);
    expect(quote.packDiscountMinor).toBe(75000);
    expect(quote.promoDiscountMinor).toBe(42500);
    expect(quote.studentTotalMinor).toBe(382500);
    expect(quote.platformCommissionMinor + quote.teacherNetMinor).toBe(
      quote.studentTotalMinor,
    );

    // Percent promo capped at promoMaxDiscountMinor
    const capped = calculateBookingQuote({
      hourlyRateMinor: 100000,
      durationMinutes: 60,
      sessionCount: 10,
      promoType: 'PERCENT',
      promoValue: 50,
      promoMaxDiscountMinor: 30000,
    });
    expect(capped.promoDiscountMinor).toBe(30000);
    expect(capped.studentTotalMinor).toBe(970000);

    // Flat promo exceeding total clamps cleanly to zero
    const clampedFlat = calculateBookingQuote({
      hourlyRateMinor: 20000,
      durationMinutes: 60,
      sessionCount: 1,
      promoType: 'FLAT',
      promoValue: 50000,
    });
    expect(clampedFlat.promoDiscountMinor).toBe(20000);
    expect(clampedFlat.studentTotalMinor).toBe(0);
    expect(clampedFlat.platformCommissionMinor).toBe(0);
    expect(clampedFlat.teacherNetMinor).toBe(0);
  });

  it('rejects non-finite, negative rates, or invalid durations/sessions', () => {
    expect(() =>
      calculateBookingQuote({ hourlyRateMinor: -100, durationMinutes: 60 }),
    ).toThrow();
    expect(() =>
      calculateBookingQuote({ hourlyRateMinor: 50000, durationMinutes: 0 }),
    ).toThrow();
    expect(() =>
      calculateBookingQuote({ hourlyRateMinor: Number.NaN, durationMinutes: 60 }),
    ).toThrow();
    expect(() =>
      calculateBookingQuote({
        hourlyRateMinor: 50000,
        durationMinutes: 60,
        sessionCount: 0,
      }),
    ).toThrow();
  });

  it('enforces 12h full refund, 2h-12h partial refund, and teacher/admin full refund tiers', () => {
    const full = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 12,
      cancelledBy: 'STUDENT',
    });
    expect(full.tier).toBe('FULL_REFUND');
    expect(full.studentRefundMinor).toBe(100000);

    const partial = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 2,
      cancelledBy: 'STUDENT',
    });
    expect(partial.tier).toBe('PARTIAL_REFUND');
    expect(partial.studentRefundMinor).toBe(50000);
    expect(partial.retainedMinor).toBe(50000);
    expect(partial.platformFeeMinor).toBe(7500);
    expect(partial.teacherCompensationMinor).toBe(42500);

    const late = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 1.99,
      cancelledBy: 'STUDENT',
    });
    expect(late.tier).toBe('NO_REFUND');
    expect(late.studentRefundMinor).toBe(0);
    expect(late.platformFeeMinor).toBe(15000);
    expect(late.teacherCompensationMinor).toBe(85000);

    const teacherCancel = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 0.25,
      cancelledBy: 'TEACHER',
    });
    expect(teacherCancel.tier).toBe('FULL_REFUND');
    expect(teacherCancel.studentRefundMinor).toBe(100000);

    const adminCancel = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: -2,
      cancelledBy: 'ADMIN',
    });
    expect(adminCancel.tier).toBe('FULL_REFUND');
    expect(adminCancel.studentRefundMinor).toBe(100000);
  });

  it('converts and formats INR and USD currencies cleanly', () => {
    expect(convertMinorCurrency(83500, 'INR', 'INR')).toBe(83500);
    expect(convertMinorCurrency(100000, 'INR', 'USD')).toBe(1200);
    expect(convertMinorCurrency(1000, 'USD', 'INR')).toBe(83500);
    expect(() => convertMinorCurrency(-1, 'INR', 'USD')).toThrow();
    expect(() => convertMinorCurrency(Number.NaN, 'INR', 'USD')).toThrow();

    expect(formatMoney(75000, 'INR', { compact: true })).toContain('750');
    expect(formatMoney(4550, 'USD')).toBe('$45.50');
    expect(formatMoney(5000, 'USD', { compact: true })).toBe('$50');
  });

  it('masks contact info prior to booking confirmation without false-positiving on code or dates', () => {
    const pre = maskContactDetails(
      'Reach me at +91 9876543210 or john.doe@example.com or https://zoom.us/j/123',
      false,
    );
    expect(pre.wasMasked).toBe(true);
    expect(pre.sanitized).not.toContain('9876543210');
    expect(pre.sanitized).not.toContain('john.doe@example.com');
    expect(pre.sanitized).not.toContain('zoom.us');

    const obfuscated = maskContactDetails(
      'Ping wa.me/919876543210 or t.me/tutor123 or mailto:me@tutor.io or 98765-43210',
      false,
    );
    expect(obfuscated.wasMasked).toBe(true);
    expect(obfuscated.sanitized).not.toContain('wa.me');
    expect(obfuscated.sanitized).not.toContain('t.me');
    expect(obfuscated.sanitized).not.toContain('me@tutor.io');
    expect(obfuscated.sanitized).not.toContain('98765-43210');

    const safeAcademicText = maskContactDetails(
      'Let us review main.py and Next.js before 2026-12-27 session',
      false,
    );
    expect(safeAcademicText.wasMasked).toBe(false);
    expect(safeAcademicText.sanitized).toContain('main.py');
    expect(safeAcademicText.sanitized).toContain('2026-12-27');

    const post = maskContactDetails('Call 9876543210 at the gate', true);
    expect(post.wasMasked).toBe(false);
    expect(post.sanitized).toContain('9876543210');
  });
});
