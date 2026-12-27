import { describe, expect, it } from 'vitest';
import {
  calculateBookingQuote,
  calculateCancellationRefund,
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
  });

  it('applies multi-hour pack and promo discount safely without negative totals', () => {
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
  });

  it('enforces 12h full refund and 2h-12h 50% cancellation tiers', () => {
    const full = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 14,
      cancelledBy: 'STUDENT',
    });
    expect(full.tier).toBe('FULL_REFUND');
    expect(full.studentRefundMinor).toBe(100000);

    const partial = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 5,
      cancelledBy: 'STUDENT',
    });
    expect(partial.tier).toBe('PARTIAL_REFUND');
    expect(partial.studentRefundMinor).toBe(50000);
    expect(partial.retainedMinor).toBe(50000);

    const late = calculateCancellationRefund({
      totalPaidMinor: 100000,
      hoursUntilStart: 1,
      cancelledBy: 'STUDENT',
    });
    expect(late.tier).toBe('NO_REFUND');
    expect(late.studentRefundMinor).toBe(0);
  });

  it('masks contact info prior to booking confirmation', () => {
    const pre = maskContactDetails(
      'Reach me at +91 9876543210 or john.doe@example.com or https://zoom.us/j/123',
      false,
    );
    expect(pre.wasMasked).toBe(true);
    expect(pre.sanitized).not.toContain('9876543210');
    expect(pre.sanitized).not.toContain('john.doe@example.com');
    expect(pre.sanitized).not.toContain('zoom.us');

    const post = maskContactDetails('Call 9876543210 at the gate', true);
    expect(post.wasMasked).toBe(false);
    expect(post.sanitized).toContain('9876543210');
  });

  it('formats INR and USD money cleanly', () => {
    expect(formatMoney(75000, 'INR', { compact: true })).toContain('750');
    expect(formatMoney(4550, 'USD')).toBe('$45.50');
  });
});
