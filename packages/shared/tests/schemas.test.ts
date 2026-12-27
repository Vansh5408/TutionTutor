import { describe, expect, it } from 'vitest';
import {
  availabilityExceptionSchema,
  bookingQuoteSchema,
  createBookingSchema,
  rescheduleBookingSchema,
  sessionNoteSchema,
  teacherSearchQuerySchema,
  validatePromoSchema,
} from '../src/index.js';

describe('TutorPulse Shared Zod Schemas', () => {
  it('validates rescheduleBookingSchema strictly with offset datetimes', () => {
    const ok = rescheduleBookingSchema.safeParse({
      startTime: '2026-12-30T10:00:00+05:30',
      reason: 'Need an evening slot instead',
    });
    expect(ok.success).toBe(true);

    const noOffset = rescheduleBookingSchema.safeParse({
      startTime: '2026-12-30T10:00:00',
    });
    expect(noOffset.success).toBe(false);

    const extraField = rescheduleBookingSchema.safeParse({
      startTime: '2026-12-30T10:00:00Z',
      totalPaidMinor: 1,
    });
    expect(extraField.success).toBe(false);
  });

  it('enforces IN_PERSON address requirement and optional promo normalization in createBookingSchema', () => {
    const missingAddress = createBookingSchema.safeParse({
      teacherId: 'teacher_1',
      subjectId: 'subj_1',
      startTime: '2026-12-30T10:00:00Z',
      durationMinutes: 60,
      mode: 'IN_PERSON',
      sessionCount: 1,
    });
    expect(missingAddress.success).toBe(false);

    const onlineWithEmptyPromo = createBookingSchema.safeParse({
      teacherId: 'teacher_1',
      subjectId: 'subj_1',
      startTime: '2026-12-30T10:00:00Z',
      durationMinutes: 90,
      mode: 'ONLINE',
      sessionCount: 5,
      promoCode: '   ',
    });
    expect(onlineWithEmptyPromo.success).toBe(true);
    if (onlineWithEmptyPromo.success) {
      expect(onlineWithEmptyPromo.data.promoCode).toBeUndefined();
    }
  });

  it('supports minimal quote previews and promo validation payloads', () => {
    const quoteOk = bookingQuoteSchema.safeParse({
      teacherId: 'teacher_1',
      durationMinutes: 60,
      sessionCount: 5,
      currency: 'USD',
      promoCode: 'welcome15',
    });
    expect(quoteOk.success).toBe(true);
    if (quoteOk.success) {
      expect(quoteOk.data.promoCode).toBe('WELCOME15');
    }

    const promoOk = validatePromoSchema.safeParse({
      code: ' welcome15 ',
      orderAmountMinor: 85000,
    });
    expect(promoOk.success).toBe(true);
    if (promoOk.success) {
      expect(promoOk.data.code).toBe('WELCOME15');
    }
  });

  it('blocks javascript: and data: XSS URLs in sessionNoteSchema resourceLinks', () => {
    const xss = sessionNoteSchema.safeParse({
      summary: 'Covered differential equations',
      resourceLinks: ['javascript:alert(1)'],
    });
    expect(xss.success).toBe(false);

    const dataUri = sessionNoteSchema.safeParse({
      summary: 'Covered differential equations',
      resourceLinks: ['data:text/html,<script>alert(1)</script>'],
    });
    expect(dataUri.success).toBe(false);

    const valid = sessionNoteSchema.safeParse({
      summary: 'Covered differential equations',
      homework: 'Solve exercises 1 to 10',
      resourceLinks: ['https://example.com/notes.pdf'],
    });
    expect(valid.success).toBe(true);
  });

  it('coerces verifiedOnly query strings accurately and validates availability exceptions', () => {
    const qFalse = teacherSearchQuerySchema.safeParse({ verifiedOnly: 'false' });
    expect(qFalse.success).toBe(true);
    if (qFalse.success) {
      expect(qFalse.data.verifiedOnly).toBe(false);
    }

    const qTrue = teacherSearchQuerySchema.safeParse({ verifiedOnly: 'true' });
    expect(qTrue.success).toBe(true);
    if (qTrue.success) {
      expect(qTrue.data.verifiedOnly).toBe(true);
    }

    const badWindow = availabilityExceptionSchema.safeParse({
      date: '2026-12-30',
      isUnavailable: false,
      startMinute: 600,
      endMinute: 610,
    });
    expect(badWindow.success).toBe(false);
  });
});
