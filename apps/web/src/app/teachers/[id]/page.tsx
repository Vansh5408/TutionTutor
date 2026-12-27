'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BadgeCheck,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  Heart,
  Laptop,
  Loader2,
  MapPin,
  ShieldCheck,
  Star,
  Tag,
  Users,
} from 'lucide-react';
import {
  calculateBookingQuote,
  type BookingMode,
  type QuoteBreakdown,
} from '@tutorpulse/shared';
import { useApp } from '@/components/providers/AppProviders';
import { webApi, type TeacherCardItem } from '@/lib/api';
import { getSwrCache, isAbortError, swrGet } from '@/lib/swr';

interface TeacherDetail extends TeacherCardItem {
  reviews: Array<{
    id: string;
    rating: number;
    comment: string;
    createdAt: string;
    student: { user: { name: string } };
  }>;
}

interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
}

export default function TeacherDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const {
    user,
    currency,
    formatDisplayMoney,
    notify,
    favoriteTeacherIds,
    togglingFavoriteId,
    toggleFavorite,
  } = useApp();

  const [teacher, setTeacher] = useState<TeacherDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [subjectId, setSubjectId] = useState('');
  const [mode, setMode] = useState<BookingMode>('ONLINE');
  const [durationMinutes, setDurationMinutes] = useState<number>(60);
  const [sessionCount, setSessionCount] = useState<1 | 5 | 10>(1);
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    return tomorrow.toISOString().slice(0, 10);
  });
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<string>('');
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromoCode, setAppliedPromoCode] = useState<string | null>(null);
  const [promoStatus, setPromoStatus] = useState<{ valid: boolean; text: string } | null>(null);
  const [checkingPromo, setCheckingPromo] = useState(false);
  const [serverQuote, setServerQuote] = useState<QuoteBreakdown | null>(null);
  const [addressLine, setAddressLine] = useState('');
  const [city, setCity] = useState('');
  const [studentNotes, setStudentNotes] = useState('');

  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'WALLET'>('UPI');
  const [useWalletBalance, setUseWalletBalance] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const next14Days = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() + (i + 1) * 24 * 60 * 60 * 1000);
      return {
        iso: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }),
      };
    });
  }, []);

  useEffect(() => {
    const teacherPath = `/api/v1/teachers/${id}`;
    const cached = getSwrCache<{ teacher: TeacherDetail }>(teacherPath);
    if (cached?.data?.teacher) {
      const t = cached.data.teacher;
      setTeacher(t);
      setSubjectId((prev) => prev || t.subjects[0]?.subjectId || '');
      setMode(t.teachingMode === 'IN_PERSON' ? 'IN_PERSON' : 'ONLINE');
      setCity(t.city);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadError(null);

    const controller = new AbortController();
    swrGet<{ teacher: TeacherDetail }>(teacherPath, {
      dedupIntervalMs: 15000,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setTeacher(res.teacher);
        setSubjectId((prev) => prev || res.teacher.subjects[0]?.subjectId || '');
        setMode(res.teacher.teachingMode === 'IN_PERSON' ? 'IN_PERSON' : 'ONLINE');
        setCity(res.teacher.city);
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        const msg = err instanceof Error ? err.message : 'Teacher not found';
        setLoadError(msg);
        notify('error', msg);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [id, notify]);

  // Auto-recalculate server quote when an applied promo is active and pricing inputs change
  useEffect(() => {
    if (!teacher || !appliedPromoCode) {
      setServerQuote(null);
      return;
    }
    let cancelled = false;
    webApi
      .post<{ quote: QuoteBreakdown }>('/api/v1/bookings/quote', {
        teacherId: teacher.id,
        durationMinutes,
        sessionCount,
        currency,
        promoCode: appliedPromoCode,
      })
      .then((res) => {
        if (cancelled) return;
        setServerQuote(res.quote);
        setPromoStatus({
          valid: true,
          text: `Promo ${appliedPromoCode} applied!`,
        });
      })
      .catch((err) => {
        if (cancelled) return;
        setServerQuote(null);
        setAppliedPromoCode(null);
        setPromoStatus({
          valid: false,
          text: err instanceof Error ? err.message : 'Promo is no longer valid for this selection.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [teacher, appliedPromoCode, durationMinutes, sessionCount, currency]);

  useEffect(() => {
    if (!teacher) return;
    const slotsPath = `/api/v1/teachers/${teacher.id}/slots?date=${selectedDate}&duration=${durationMinutes}`;
    const cached = getSwrCache<{ slots: SlotItem[] }>(slotsPath);
    if (cached?.data?.slots) {
      setSlots(cached.data.slots);
      setSelectedSlot(cached.data.slots[0]?.startTime ?? '');
      setLoadingSlots(false);
    } else {
      setLoadingSlots(true);
    }

    const controller = new AbortController();
    swrGet<{ slots: SlotItem[] }>(slotsPath, {
      dedupIntervalMs: 10000,
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setSlots(res.slots);
        setSelectedSlot(res.slots[0]?.startTime ?? '');
      })
      .catch((err) => {
        if (isAbortError(err) || controller.signal.aborted) return;
        setSlots([]);
        setSelectedSlot('');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingSlots(false);
      });

    return () => controller.abort();
  }, [teacher, selectedDate, durationMinutes]);

  const localQuote = useMemo(() => {
    if (!teacher) return null;
    const packBps =
      sessionCount === 10
        ? teacher.pack10DiscountBps
        : sessionCount === 5
          ? teacher.pack5DiscountBps
          : 0;
    return calculateBookingQuote({
      hourlyRateMinor: teacher.hourlyRateMinor,
      durationMinutes,
      sessionCount,
      packDiscountBps: packBps,
    });
  }, [teacher, durationMinutes, sessionCount]);

  const handleApplyPromo = async () => {
    if (!teacher) return;
    const cleaned = promoCode.trim().toUpperCase();
    if (!cleaned) {
      setAppliedPromoCode(null);
      setServerQuote(null);
      setPromoStatus(null);
      notify('info', 'Enter a promo code first (e.g., WELCOME15).');
      return;
    }

    setCheckingPromo(true);
    setPromoStatus(null);
    try {
      const validateRes = await webApi.post<{
        valid: boolean;
        message?: string;
        discountMinor?: number;
        finalTotalMinor?: number;
        promo?: { code: string; discountType: string; value: number };
      }>('/api/v1/promos/validate', {
        code: cleaned,
        teacherId: teacher.id,
        durationMinutes,
        sessionCount,
        currency,
      });

      if (!validateRes.valid) {
        setAppliedPromoCode(null);
        setServerQuote(null);
        const msg = validateRes.message ?? 'Promo code is invalid or expired.';
        setPromoStatus({ valid: false, text: msg });
        notify('error', msg);
        return;
      }

      const res = await webApi.post<{ quote: QuoteBreakdown }>(
        '/api/v1/bookings/quote',
        {
          teacherId: teacher.id,
          durationMinutes,
          sessionCount,
          currency,
          promoCode: cleaned,
        },
      );
      setServerQuote(res.quote);
      setAppliedPromoCode(cleaned);

      setPromoStatus({
        valid: true,
        text: validateRes.message || `Promo ${cleaned} applied!`,
      });
      notify('success', `Promo code ${cleaned} applied.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid promo code.';
      setAppliedPromoCode(null);
      setPromoStatus({ valid: false, text: msg });
      notify('error', msg);
      setServerQuote(null);
    } finally {
      setCheckingPromo(false);
    }
  };

  const handleBookAndPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      notify('info', 'Please sign in as a Student to book a session.');
      router.push('/login');
      return;
    }
    if (user.role !== 'STUDENT') {
      notify('error', 'Switch to a Student account to create bookings.');
      return;
    }
    if (!teacher || !selectedSlot || !subjectId) {
      notify('error', 'Please select a valid date and time slot.');
      return;
    }
    if (mode === 'IN_PERSON' && (!addressLine.trim() || !city.trim())) {
      notify('error', 'Enter your home visit address and city.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await webApi.post<{ booking: { id: string; bookingCode: string } }>(
        '/api/v1/bookings',
        {
          teacherId: teacher.id,
          subjectId,
          startTime: selectedSlot,
          durationMinutes,
          mode,
          sessionCount,
          currency,
          promoCode: appliedPromoCode ?? undefined,
          addressLine: mode === 'IN_PERSON' ? addressLine.trim() : undefined,
          city: mode === 'IN_PERSON' ? city.trim() : undefined,
          studentNotes: studentNotes.trim() || undefined,
        },
        { idempotent: true },
      );

      await webApi.post(
        `/api/v1/bookings/${created.booking.id}/checkout`,
        {
          provider: 'SANDBOX',
          paymentMethod,
          useWalletBalance,
          sandboxOutcome: 'SUCCEED',
        },
        { idempotent: true },
      );

      notify('success', `Booking ${created.booking.bookingCode} confirmed into Escrow!`);
      router.push('/student');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Booking checkout failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6 animate-pulse">
        <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 space-y-6">
            <div className="h-80 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
            <div className="h-48 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
          </div>
          <div className="lg:col-span-5 h-[520px] rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        </div>
      </div>
    );
  }

  if (!teacher) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-20 text-center space-y-4">
        <h1 className="text-xl font-bold text-slate-900 dark:text-white">
          Teacher Profile Unavailable
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          {loadError ?? 'Teacher profile not found or awaiting KYC approval.'}
        </p>
        <Link
          href="/teachers"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Teachers
        </Link>
      </div>
    );
  }

  const activeQuote = serverQuote ?? localQuote;
  const activeQuoteCurrency = serverQuote ? currency : teacher.currency;
  const isFavorite = favoriteTeacherIds.includes(teacher.id);
  const isTogglingFav = togglingFavoriteId === teacher.id;

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <Link
          href="/teachers"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-500"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> All Verified Teachers
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* LEFT PROFILE INFO */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="flex items-center gap-4">
                <div className="h-16 w-16 rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-600 text-white text-2xl font-extrabold flex items-center justify-center shrink-0">
                  {teacher.user.name
                    .split(' ')
                    .slice(0, 2)
                    .map((p) => p[0])
                    .join('')
                    .toUpperCase()}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h1 className="text-2xl font-extrabold text-slate-900 dark:text-white">
                      {teacher.user.name}
                    </h1>
                    <BadgeCheck className="h-5 w-5 text-emerald-500 shrink-0" />
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    {teacher.qualifications}
                  </p>
                  <div className="flex flex-wrap gap-3 mt-2 text-xs text-slate-600 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-semibold">
                      <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
                      {teacher.averageRating > 0 ? teacher.averageRating.toFixed(2) : 'New'} ({teacher.totalReviews} reviews)
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {teacher.city}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Clock className="h-3.5 w-3.5" /> {teacher.yearsExperience} yrs • {Math.round(teacher.totalCompletedHours)}h taught
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center sm:flex-col sm:items-end justify-between gap-2">
                <div className="sm:text-right">
                  <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400">
                    {formatDisplayMoney(teacher.hourlyRateMinor, teacher.currency)}
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-400">per hour</div>
                </div>

                <button
                  type="button"
                  disabled={isTogglingFav}
                  onClick={() => void toggleFavorite(teacher.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition-colors ${
                    isFavorite
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-rose-500/40 hover:text-rose-500'
                  }`}
                >
                  {isTogglingFav ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Heart className={`h-3.5 w-3.5 ${isFavorite ? 'fill-rose-500 text-rose-500' : ''}`} />
                  )}
                  {isFavorite ? 'Saved' : 'Save Tutor'}
                </button>
              </div>
            </div>

            <div>
              <h2 className="font-bold text-xs uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                About Tutor
              </h2>
              <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-2">
                {teacher.headline}
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {teacher.bio}
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 p-4 border border-slate-200 dark:border-slate-800">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-2">
                  Subjects & Grades
                </div>
                <div className="space-y-2">
                  {teacher.subjects.map((s) => (
                    <div key={s.id} className="text-sm text-slate-900 dark:text-white">
                      <span className="font-semibold">{s.subject.name}</span>
                      <div className="text-xs text-slate-600 dark:text-slate-400">
                        {s.gradeLevels.join(', ')}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 p-4 border border-slate-200 dark:border-slate-800">
                <div className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase mb-2">
                  Languages & Radius
                </div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  {teacher.languages.join(', ')}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                  Home Tuition Radius: {teacher.serviceRadiusKm} km around {teacher.city}
                </p>
              </div>
            </div>
          </div>

          {/* REVIEWS */}
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-4">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Verified Student Reviews
            </h2>
            {teacher.reviews.length === 0 ? (
              <p className="text-sm text-slate-600 dark:text-slate-400">No verified reviews yet.</p>
            ) : (
              <div className="space-y-4">
                {teacher.reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 space-y-1.5"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {rev.student.user.name}
                      </span>
                      <span className="text-amber-500 font-semibold">
                        {'★'.repeat(rev.rating)}
                      </span>
                    </div>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{rev.comment}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* RIGHT BOOKING & ESCROW CHECKOUT */}
        <div className="lg:col-span-5">
          <form
            onSubmit={handleBookAndPay}
            className="rounded-3xl border border-emerald-500/30 bg-white dark:bg-slate-900 p-6 shadow-2xl space-y-5 sticky top-24"
          >
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Book & Pay Securely
              </h2>
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                <ShieldCheck className="h-4 w-4" /> Escrow Protected
              </span>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Subject
              </label>
              <select
                value={subjectId}
                onChange={(e) => setSubjectId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white outline-none"
              >
                {teacher.subjects.map((s) => (
                  <option key={s.subjectId} value={s.subjectId}>
                    {s.subject.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Tuition Mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={teacher.teachingMode === 'IN_PERSON'}
                  onClick={() => setMode('ONLINE')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all disabled:opacity-40 ${
                    mode === 'ONLINE'
                      ? 'bg-emerald-500/15 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Laptop className="h-4 w-4" /> Online Live
                </button>
                <button
                  type="button"
                  disabled={teacher.teachingMode === 'ONLINE'}
                  onClick={() => setMode('IN_PERSON')}
                  className={`py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all disabled:opacity-40 ${
                    mode === 'IN_PERSON'
                      ? 'bg-amber-500/15 border-amber-500 text-amber-600 dark:text-amber-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Users className="h-4 w-4" /> Home Tuition (OTP)
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Duration per Session
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[30, 60, 90, 120, 180].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => {
                      setDurationMinutes(m);
                      setServerQuote(null);
                    }}
                    className={`py-2 rounded-xl text-xs font-bold ${
                      durationMinutes === m
                        ? 'bg-emerald-500 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m < 60 ? `${m}m` : `${m / 60}h`}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                Session Pack
              </label>
              <div className="grid grid-cols-3 gap-2">
                {([1, 5, 10] as const).map((cnt) => (
                  <button
                    key={cnt}
                    type="button"
                    onClick={() => {
                      setSessionCount(cnt);
                      setServerQuote(null);
                    }}
                    className={`py-2 rounded-xl text-xs font-bold ${
                      sessionCount === cnt
                        ? 'bg-amber-500 text-slate-950'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {cnt === 1 ? '1 Session' : `${cnt}-Pack`}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                <Calendar className="h-3.5 w-3.5" /> Select Date & Available Slot
              </label>
              <select
                value={selectedDate}
                onChange={(e) => {
                  setSelectedDate(e.target.value);
                  setServerQuote(null);
                }}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
              >
                {next14Days.map((d) => (
                  <option key={d.iso} value={d.iso}>
                    {d.label}
                  </option>
                ))}
              </select>

              {loadingSlots ? (
                <p className="text-xs text-slate-600 dark:text-slate-400 py-2 flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-500" />
                  Checking live availability...
                </p>
              ) : slots.length === 0 ? (
                <p className="text-xs text-rose-500 py-2">No open slots on this date.</p>
              ) : (
                <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto pt-1">
                  {slots.map((slot) => (
                    <button
                      key={slot.startTime}
                      type="button"
                      onClick={() => setSelectedSlot(slot.startTime)}
                      className={`py-1.5 px-2 rounded-lg text-[11px] font-semibold border transition-all ${
                        selectedSlot === slot.startTime
                          ? 'bg-emerald-500 text-white border-emerald-500'
                          : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
                      }`}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>
              )}
            </div>

            {mode === 'IN_PERSON' && (
              <div className="space-y-2 rounded-2xl bg-amber-500/10 border border-amber-500/30 p-3">
                <div className="text-xs font-bold text-amber-700 dark:text-amber-400">
                  Home Visit Address (OTP Check-In Enabled)
                </div>
                <input
                  required
                  value={addressLine}
                  onChange={(e) => setAddressLine(e.target.value)}
                  placeholder="House/Flat No, Street, Landmark"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
                <input
                  required
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  placeholder="City"
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
              </div>
            )}

            <div className="space-y-1">
              <div className="flex gap-2">
                <div className="flex items-center gap-1.5 flex-1 rounded-xl border border-slate-200 dark:border-slate-800 px-3 bg-slate-50 dark:bg-slate-950">
                  <Tag className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                  <input
                    value={promoCode}
                    onChange={(e) => {
                      setPromoCode(e.target.value.toUpperCase());
                      setAppliedPromoCode(null);
                      setServerQuote(null);
                      setPromoStatus(null);
                    }}
                    placeholder="Promo (WELCOME15)"
                    className="w-full bg-transparent py-2 text-xs text-slate-900 dark:text-white outline-none"
                  />
                </div>
                <button
                  type="button"
                  disabled={checkingPromo}
                  onClick={() => void handleApplyPromo()}
                  className="px-3.5 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold hover:bg-emerald-500 hover:text-white disabled:opacity-50 transition-colors"
                >
                  {checkingPromo ? 'Checking...' : 'Apply'}
                </button>
              </div>
              {promoStatus && (
                <p
                  className={`text-[11px] font-semibold ${
                    promoStatus.valid ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                  }`}
                >
                  {promoStatus.text}
                </p>
              )}
            </div>

            <textarea
              rows={2}
              value={studentNotes}
              onChange={(e) => setStudentNotes(e.target.value)}
              placeholder="Topics you want to cover (optional)"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
            />

            {activeQuote && (
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-950 p-4 space-y-1.5 text-xs border border-slate-200 dark:border-slate-800">
                <div className="flex justify-between">
                  <span className="text-slate-600 dark:text-slate-400">Base Tuition</span>
                  <span className="text-slate-900 dark:text-white font-medium">
                    {formatDisplayMoney(activeQuote.baseTuitionMinor, activeQuoteCurrency)}
                  </span>
                </div>
                {activeQuote.packDiscountMinor > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Pack Discount</span>
                    <span>-{formatDisplayMoney(activeQuote.packDiscountMinor, activeQuoteCurrency)}</span>
                  </div>
                )}
                {activeQuote.promoDiscountMinor > 0 && (
                  <div className="flex justify-between text-emerald-600 dark:text-emerald-400">
                    <span>Promo Savings</span>
                    <span>-{formatDisplayMoney(activeQuote.promoDiscountMinor, activeQuoteCurrency)}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm font-extrabold pt-2 border-t border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white">
                  <span>Total Payable (Escrow)</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {formatDisplayMoney(activeQuote.studentTotalMinor, activeQuoteCurrency)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1">
                  <CreditCard className="h-3.5 w-3.5" /> Sandbox / Adapter Payment
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={useWalletBalance}
                    onChange={(e) => setUseWalletBalance(e.target.checked)}
                    className="accent-emerald-500"
                  />
                  <span>Use Wallet First</span>
                </label>
              </div>
              {user?.wallet && (
                <div className="text-[11px] text-slate-600 dark:text-slate-400">
                  Available Wallet Balance:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400">
                    {formatDisplayMoney(user.wallet.availableMinor, user.wallet.currency)}
                  </strong>
                </div>
              )}
              <div className="grid grid-cols-3 gap-2">
                {(['UPI', 'CARD', 'WALLET'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPaymentMethod(m)}
                    className={`py-2 rounded-xl text-xs font-bold border ${
                      paymentMethod === m
                        ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !selectedSlot}
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-2 transition-all"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Confirm & Pay into Escrow
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
