import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  ALLOWED_DURATIONS_MINUTES,
  ALLOWED_PACK_HOURS,
  calculateBookingQuote,
  calculateCancellationRefund,
  cancelBookingSchema,
  convertMinorCurrency,
  createBookingSchema,
  createDisputeSchema,
  CURRENCY_CODES,
  formatMoney,
  rescheduleBookingSchema,
  reviewSchema,
  validatePromoSchema,
  type BookingMode,
  type CurrencyCode,
  type TeachingMode,
} from '@tutorpulse/shared';
import { useMobileAuth } from '../../src/context/MobileAuthContext';
import {
  FeedbackBanner,
  NotificationsModal,
  PortalHeader,
  RoleGuard,
  StatusBadge,
} from '../../src/components/ui';
import {
  formatBookingDateTime,
  formatSlotTime,
  getNext7UtcDays,
} from '../../src/lib/dates';
import { getErrorMessage, mobileApi } from '../../src/lib/mobile-api';
import { colors, radius } from '../../src/theme/tokens';

interface SubjectItem {
  id: string;
  name: string;
  category: string;
}

interface MobileTeacher {
  id: string;
  headline: string;
  bio: string;
  city: string;
  locality?: string | null;
  hourlyRateMinor: number;
  currency: CurrencyCode;
  teachingMode: TeachingMode;
  pack5DiscountBps: number;
  pack10DiscountBps: number;
  averageRating: number;
  totalReviews: number;
  totalCompletedHours: number;
  kycStatus?: string;
  user: { id?: string; name: string };
  subjects: Array<{ subjectId: string; gradeLevels?: string[]; subject: { name: string } }>;
}

interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
}

interface ValidatedPromo {
  code: string;
  discountType: 'PERCENT' | 'FLAT';
  value: number;
  maxDiscountMinor?: number | null;
  minOrderMinor: number;
  currency?: CurrencyCode;
}

interface LedgerEntryItem {
  id: string;
  entryType: string;
  direction: 'CREDIT' | 'DEBIT';
  amountMinor: number;
  currency: CurrencyCode;
  description: string;
  createdAt: string;
}

interface MobileBooking {
  id: string;
  bookingCode: string;
  teacherId: string;
  mode: BookingMode;
  status: string;
  escrowStatus: string;
  durationMinutes: number;
  sessionCount: number;
  totalPaidMinor: number;
  currency: CurrencyCode;
  startTime: string;
  endTime: string;
  addressLine?: string | null;
  city?: string | null;
  subject: { id: string; name: string };
  teacher: { id: string; user: { name: string } };
  otps: Array<{ otpType: string; code: string | null; verifiedAt: string | null }>;
  sessionNote?: {
    summary: string;
    homework?: string | null;
    resourceLinks?: string[];
  } | null;
  review?: {
    rating: number;
    comment: string;
  } | null;
  dispute?: {
    status: string;
    reason: string;
  } | null;
}

function StudentPortalContent() {
  const { user, currency, setCurrency } = useMobileAuth();
  const next7Days = useMemo(() => getNext7UtcDays(), []);
  const firstDay = next7Days[0]?.date ?? new Date().toISOString().slice(0, 10);

  const [tab, setTab] = useState<'explore' | 'favorites' | 'bookings'>('explore');
  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [teachers, setTeachers] = useState<MobileTeacher[]>([]);
  const [favorites, setFavorites] = useState<MobileTeacher[]>([]);
  const [favoriteIds, setFavoriteIds] = useState<Set<string>>(new Set());
  const [bookings, setBookings] = useState<MobileBooking[]>([]);
  const [walletMinor, setWalletMinor] = useState(0);
  const [walletCurrency, setWalletCurrency] = useState<CurrencyCode>('INR');
  const [ledger, setLedger] = useState<LedgerEntryItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  // Explore Filters
  const [searchQ, setSearchQ] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | TeachingMode>('ALL');
  const [subjectFilter, setSubjectFilter] = useState<string>('');
  const [bookingFilter, setBookingFilter] = useState<'ALL' | 'UPCOMING' | 'COMPLETED'>('ALL');

  // Booking Configuration Modal State
  const [bookingTeacher, setBookingTeacher] = useState<MobileTeacher | null>(null);
  const [selectedSubjectId, setSelectedSubjectId] = useState('');
  const [selectedDate, setSelectedDate] = useState(firstDay);
  const [duration, setDuration] = useState<number>(60);
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [packCount, setPackCount] = useState<1 | 5 | 10>(1);
  const [mode, setMode] = useState<BookingMode>('ONLINE');
  const [address, setAddress] = useState(user?.studentProfile?.addressLine ?? '42 Indiranagar');
  const [cityInput, setCityInput] = useState(user?.studentProfile?.city ?? 'Bengaluru');
  const [studentNotes, setStudentNotes] = useState('');
  const [promoInput, setPromoInput] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<ValidatedPromo | null>(null);
  const [promoStatus, setPromoStatus] = useState<string | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const lastPromoKeyRef = useRef<string | null>(null);
  const [paymentMethod, setPaymentMethod] = useState<'UPI' | 'CARD' | 'WALLET'>('UPI');
  const [useWalletBalance, setUseWalletBalance] = useState(true);
  const [bookingBusy, setBookingBusy] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);

  // Wallet Top-Up Modal
  const [showWalletModal, setShowWalletModal] = useState(false);
  const [topupAmountMajor, setTopupAmountMajor] = useState('1000');
  const [topupBusy, setTopupBusy] = useState(false);

  // Cancel Modal
  const [cancelTarget, setCancelTarget] = useState<MobileBooking | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelBusy, setCancelBusy] = useState(false);

  // Reschedule Modal
  const [rescheduleTarget, setRescheduleTarget] = useState<MobileBooking | null>(null);
  const [reschedDate, setReschedDate] = useState(firstDay);
  const [reschedSlots, setReschedSlots] = useState<SlotItem[]>([]);
  const [reschedSlotsLoading, setReschedSlotsLoading] = useState(false);
  const [reschedSlot, setReschedSlot] = useState<SlotItem | null>(null);
  const [reschedReason, setReschedReason] = useState('');
  const [reschedBusy, setReschedBusy] = useState(false);

  // Review Modal
  const [reviewTarget, setReviewTarget] = useState<MobileBooking | null>(null);
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);

  // Dispute Modal
  const [disputeTarget, setDisputeTarget] = useState<MobileBooking | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [disputeBusy, setDisputeBusy] = useState(false);

  const normalizeFavorites = (payload: {
    favorites?: Array<{ teacher?: MobileTeacher; teacherId?: string } & Partial<MobileTeacher>>;
  }): MobileTeacher[] => {
    const raw = payload.favorites ?? [];
    const list: MobileTeacher[] = [];
    for (const item of raw) {
      if (item.teacher && item.teacher.id) {
        list.push(item.teacher);
      } else if (item.id && item.user) {
        list.push(item as MobileTeacher);
      }
    }
    return list;
  };

  const loadPortalData = useCallback(async () => {
    try {
      const [bRes, wRes, sRes, fRes, nRes] = await Promise.all([
        mobileApi.get<{ bookings: MobileBooking[] }>('/api/v1/bookings'),
        mobileApi.get<{
          wallet: {
            availableMinor: number;
            currency: CurrencyCode;
            ledgerEntries?: LedgerEntryItem[];
          };
        }>('/api/v1/wallet'),
        mobileApi.get<{ subjects: SubjectItem[] }>('/api/v1/subjects'),
        mobileApi
          .get<{ favorites: Array<{ teacher?: MobileTeacher } & Partial<MobileTeacher>> }>(
            '/api/v1/favorites',
          )
          .catch(() => ({ favorites: [] })),
        mobileApi
          .get<{ notifications: Array<{ isRead: boolean }>; unreadCount?: number }>(
            '/api/v1/notifications',
          )
          .catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);

      setBookings(bRes.bookings);
      setWalletMinor(wRes.wallet.availableMinor);
      setWalletCurrency(wRes.wallet.currency ?? 'INR');
      setLedger(wRes.wallet.ledgerEntries ?? []);
      setSubjects(sRes.subjects);

      const favList = normalizeFavorites(fRes);
      setFavorites(favList);
      setFavoriteIds(new Set(favList.map((t) => t.id)));

      const nCount =
        typeof nRes.unreadCount === 'number'
          ? nRes.unreadCount
          : nRes.notifications.filter((n) => !n.isRead).length;
      setUnreadCount(nCount);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to refresh Student Hub data.'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadTeachers = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (searchQ.trim()) qs.set('q', searchQ.trim());
      if (modeFilter !== 'ALL') qs.set('mode', modeFilter);
      if (subjectFilter) qs.set('subjectId', subjectFilter);
      const tRes = await mobileApi.get<{ teachers: MobileTeacher[] }>(
        `/api/v1/teachers?${qs.toString()}`,
      );
      setTeachers(tRes.teachers);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to search tutors.'),
      });
    }
  }, [searchQ, modeFilter, subjectFilter]);

  const loadData = useCallback(async () => {
    await Promise.all([loadPortalData(), loadTeachers()]);
  }, [loadPortalData, loadTeachers]);

  useEffect(() => {
    void loadPortalData();
  }, [loadPortalData]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadTeachers();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadTeachers]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  };

  // Load slots for Booking Modal
  useEffect(() => {
    if (!bookingTeacher) return;
    let active = true;
    setSlotsLoading(true);
    setSelectedSlot(null);
    mobileApi
      .get<{ slots: SlotItem[] }>(
        `/api/v1/teachers/${bookingTeacher.id}/slots?date=${selectedDate}&duration=${duration}`,
      )
      .then((res) => {
        if (!active) return;
        setSlots(res.slots);
        if (res.slots[0]) {
          setSelectedSlot(res.slots[0]);
        }
      })
      .catch(() => {
        if (active) setSlots([]);
      })
      .finally(() => {
        if (active) setSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [bookingTeacher, selectedDate, duration]);

  // Load slots for Reschedule Modal
  useEffect(() => {
    if (!rescheduleTarget) return;
    let active = true;
    setReschedSlotsLoading(true);
    setReschedSlot(null);
    mobileApi
      .get<{ slots: SlotItem[] }>(
        `/api/v1/teachers/${rescheduleTarget.teacherId}/slots?date=${reschedDate}&duration=${rescheduleTarget.durationMinutes}`,
      )
      .then((res) => {
        if (!active) return;
        setReschedSlots(res.slots);
        if (res.slots[0]) setReschedSlot(res.slots[0]);
      })
      .catch(() => {
        if (active) setReschedSlots([]);
      })
      .finally(() => {
        if (active) setReschedSlotsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [rescheduleTarget, reschedDate]);

  const openBookModal = (teacher: MobileTeacher) => {
    setBookingTeacher(teacher);
    setSelectedSubjectId(teacher.subjects[0]?.subjectId ?? '');
    setSelectedDate(firstDay);
    setDuration(60);
    setPackCount(1);
    const defaultMode: BookingMode =
      teacher.teachingMode === 'IN_PERSON' ? 'IN_PERSON' : 'ONLINE';
    setMode(defaultMode);
    setCityInput(user?.studentProfile?.city ?? teacher.city);
    setPromoInput('');
    setAppliedPromo(null);
    setPromoStatus(null);
    lastPromoKeyRef.current = null;
    setStudentNotes('');
  };

  const toggleFavorite = async (teacher: MobileTeacher) => {
    const isFav = favoriteIds.has(teacher.id);
    try {
      if (isFav) {
        await mobileApi.delete(`/api/v1/favorites/${teacher.id}`);
        setFavoriteIds((prev) => {
          const next = new Set(prev);
          next.delete(teacher.id);
          return next;
        });
        setFavorites((prev) => prev.filter((t) => t.id !== teacher.id));
      } else {
        await mobileApi.post(`/api/v1/favorites/${teacher.id}`, {});
        setFavoriteIds((prev) => new Set(prev).add(teacher.id));
        setFavorites((prev) =>
          prev.some((t) => t.id === teacher.id) ? prev : [teacher, ...prev],
        );
      }
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not update saved tutors.'),
      });
    }
  };

  // Live quote preview using shared calculateBookingQuote
  const liveQuote = useMemo(() => {
    if (!bookingTeacher) return null;
    const rateInCurrency =
      bookingTeacher.currency === currency
        ? bookingTeacher.hourlyRateMinor
        : convertMinorCurrency(bookingTeacher.hourlyRateMinor, bookingTeacher.currency, currency);
    const packDiscountBps =
      packCount === 10
        ? bookingTeacher.pack10DiscountBps
        : packCount === 5
          ? bookingTeacher.pack5DiscountBps
          : 0;

    const prePromo = calculateBookingQuote({
      hourlyRateMinor: rateInCurrency,
      durationMinutes: duration,
      sessionCount: packCount,
      packDiscountBps,
    });

    const promoEligible =
      appliedPromo &&
      (!appliedPromo.currency || appliedPromo.currency === currency) &&
      prePromo.studentTotalMinor >= appliedPromo.minOrderMinor;

    return {
      rateInCurrency,
      promoEligible: Boolean(promoEligible),
      breakdown: calculateBookingQuote({
        hourlyRateMinor: rateInCurrency,
        durationMinutes: duration,
        sessionCount: packCount,
        packDiscountBps,
        promoType: promoEligible ? appliedPromo?.discountType : undefined,
        promoValue: promoEligible ? appliedPromo?.value : undefined,
        promoMaxDiscountMinor:
          promoEligible && appliedPromo?.maxDiscountMinor
            ? appliedPromo.maxDiscountMinor
            : undefined,
      }),
    };
  }, [bookingTeacher, currency, duration, packCount, appliedPromo]);

  const validatePromoCode = useCallback(
    async (
      rawCode: string,
      teacherId: string,
      durMinutes: number,
      sessCount: 1 | 5 | 10,
      targetCurrency: CurrencyCode,
    ) => {
      const code = rawCode.trim().toUpperCase();
      if (!code) {
        lastPromoKeyRef.current = null;
        setAppliedPromo(null);
        setPromoStatus(null);
        return;
      }

      const nextKey = `${code}|${teacherId}|${durMinutes}|${sessCount}|${targetCurrency}`;
      lastPromoKeyRef.current = nextKey;

      const parsedPromo = validatePromoSchema.safeParse({
        code,
        teacherId,
        durationMinutes: durMinutes,
        sessionCount: sessCount,
        currency: targetCurrency,
      });
      if (!parsedPromo.success) {
        setAppliedPromo(null);
        setPromoStatus(
          parsedPromo.error.issues[0]?.message ?? 'Enter a valid promo code.',
        );
        return;
      }

      setPromoBusy(true);
      setPromoStatus(null);
      try {
        const res = await mobileApi.post<{
          valid: boolean;
          promo?: ValidatedPromo;
          discountMinor: number;
          finalTotalMinor?: number;
          currency?: CurrencyCode;
          code?: string;
          message: string;
        }>('/api/v1/promos/validate', parsedPromo.data);

        if (!res.valid || !res.promo) {
          setAppliedPromo(null);
          setPromoStatus(res.message || 'Promo code is not valid for this order.');
          return;
        }

        const sourceCurrency = res.promo.currency ?? res.currency ?? 'INR';
        const normalizedPromo: ValidatedPromo =
          sourceCurrency === targetCurrency
            ? { ...res.promo, currency: targetCurrency }
            : {
                ...res.promo,
                currency: targetCurrency,
                minOrderMinor: convertMinorCurrency(
                  res.promo.minOrderMinor,
                  sourceCurrency,
                  targetCurrency,
                ),
                value:
                  res.promo.discountType === 'FLAT'
                    ? convertMinorCurrency(res.promo.value, sourceCurrency, targetCurrency)
                    : res.promo.value,
                maxDiscountMinor:
                  res.promo.maxDiscountMinor != null
                    ? convertMinorCurrency(
                        res.promo.maxDiscountMinor,
                        sourceCurrency,
                        targetCurrency,
                      )
                    : null,
              };

        setAppliedPromo(normalizedPromo);
        setPromoStatus(
          res.discountMinor > 0
            ? `Applied ${normalizedPromo.code} (-${formatMoney(res.discountMinor, targetCurrency, { compact: true })})!`
            : `Applied ${normalizedPromo.code}!`,
        );
      } catch (err) {
        setAppliedPromo(null);
        setPromoStatus(getErrorMessage(err, 'Invalid promo code.'));
      } finally {
        setPromoBusy(false);
      }
    },
    [],
  );

  // Clear stale promo values on currency/configuration changes and re-validate if active
  useEffect(() => {
    if (!bookingTeacher || !appliedPromo) return;
    const nextKey = `${appliedPromo.code}|${bookingTeacher.id}|${duration}|${packCount}|${currency}`;
    if (lastPromoKeyRef.current === nextKey) return;
    if (appliedPromo.currency && appliedPromo.currency !== currency) {
      setAppliedPromo(null);
    }
    void validatePromoCode(
      appliedPromo.code,
      bookingTeacher.id,
      duration,
      packCount,
      currency,
    );
  }, [bookingTeacher, currency, duration, packCount, appliedPromo, validatePromoCode]);

  const handleApplyPromo = async () => {
    if (!bookingTeacher) return;
    await validatePromoCode(
      promoInput,
      bookingTeacher.id,
      duration,
      packCount,
      currency,
    );
  };

  const handleConfirmAndPay = async () => {
    if (!bookingTeacher || !selectedSubjectId || !selectedSlot) {
      setBanner({ type: 'error', message: 'Please pick a subject and open time slot.' });
      return;
    }

    const bookingPayload = {
      teacherId: bookingTeacher.id,
      subjectId: selectedSubjectId,
      startTime: selectedSlot.startTime,
      durationMinutes: duration,
      mode,
      sessionCount: packCount,
      currency,
      ...(appliedPromo && liveQuote?.promoEligible
        ? { promoCode: appliedPromo.code }
        : {}),
      ...(mode === 'IN_PERSON'
        ? { addressLine: address.trim(), city: cityInput.trim() }
        : {}),
      ...(studentNotes.trim() ? { studentNotes: studentNotes.trim() } : {}),
    };

    const parsedBooking = createBookingSchema.safeParse(bookingPayload);
    if (!parsedBooking.success) {
      setBanner({
        type: 'error',
        message:
          parsedBooking.error.issues[0]?.message ?? 'Please check your booking details.',
      });
      return;
    }

    setBookingBusy(true);
    try {
      const created = await mobileApi.post<{
        booking: { id: string; bookingCode: string };
      }>('/api/v1/bookings', parsedBooking.data, { idempotent: true });

      await mobileApi.post(
        `/api/v1/bookings/${created.booking.id}/checkout`,
        {
          provider: 'SANDBOX',
          paymentMethod,
          useWalletBalance,
          sandboxOutcome: 'SUCCEED',
        },
        { idempotent: true },
      );

      setBookingTeacher(null);
      setTab('bookings');
      setBanner({
        type: 'success',
        message: `Booking ${created.booking.bookingCode} confirmed & held in Escrow!`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Booking or checkout failed.'),
      });
    } finally {
      setBookingBusy(false);
    }
  };

  const handlePayPendingBooking = async (booking: MobileBooking) => {
    if (payingBookingId) return;
    setPayingBookingId(booking.id);
    try {
      await mobileApi.post(
        `/api/v1/bookings/${booking.id}/checkout`,
        {
          provider: 'SANDBOX',
          paymentMethod: 'UPI',
          useWalletBalance: true,
          sandboxOutcome: 'SUCCEED',
        },
        { idempotent: true },
      );
      setBanner({
        type: 'success',
        message: `${booking.bookingCode} paid and confirmed into Escrow!`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Checkout failed.'),
      });
    } finally {
      setPayingBookingId(null);
    }
  };

  const handleTopUp = async (amountMajor: number) => {
    const minor = Math.round(amountMajor * 100);
    if (minor < 1000 || minor > 5000000) {
      setBanner({
        type: 'error',
        message: 'Top-up must be between 10 and 50,000 major units.',
      });
      return;
    }
    setTopupBusy(true);
    try {
      await mobileApi.post('/api/v1/wallet/sandbox-topup', { amountMinor: minor });
      setShowWalletModal(false);
      setBanner({
        type: 'success',
        message: `Added ${formatMoney(minor, walletCurrency, { compact: true })} to your Sandbox Wallet.`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Wallet top-up failed.'),
      });
    } finally {
      setTopupBusy(false);
    }
  };

  const handleCancelBooking = async () => {
    if (!cancelTarget) return;
    const parsed = cancelBookingSchema.safeParse({ reason: cancelReason.trim() });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: 'Please provide at least 5 characters for cancellation reason.',
      });
      return;
    }
    setCancelBusy(true);
    try {
      await mobileApi.post(`/api/v1/bookings/${cancelTarget.id}/cancel`, parsed.data);
      const code = cancelTarget.bookingCode;
      setCancelTarget(null);
      setCancelReason('');
      setBanner({ type: 'success', message: `Booking ${code} cancelled.` });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Cancellation failed.'),
      });
    } finally {
      setCancelBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!rescheduleTarget || !reschedSlot) {
      setBanner({ type: 'error', message: 'Select a new open slot first.' });
      return;
    }
    const parsed = rescheduleBookingSchema.safeParse({
      startTime: reschedSlot.startTime,
      ...(reschedReason.trim() ? { reason: reschedReason.trim() } : {}),
    });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message:
          parsed.error.issues[0]?.message ?? 'Provide a valid slot and optional reason (min 3 chars).',
      });
      return;
    }
    setReschedBusy(true);
    try {
      await mobileApi.post(
        `/api/v1/bookings/${rescheduleTarget.id}/reschedule`,
        parsed.data,
      );
      const code = rescheduleTarget.bookingCode;
      setRescheduleTarget(null);
      setReschedReason('');
      setBanner({
        type: 'success',
        message: `Booking ${code} rescheduled to ${formatSlotTime(reschedSlot.startTime)}.`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Reschedule failed (check 12h policy).'),
      });
    } finally {
      setReschedBusy(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!reviewTarget) return;
    const parsed = reviewSchema.safeParse({
      rating: reviewRating,
      comment: reviewComment.trim(),
    });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: 'Review comment must be at least 10 characters.',
      });
      return;
    }
    setReviewBusy(true);
    try {
      await mobileApi.post(`/api/v1/bookings/${reviewTarget.id}/review`, parsed.data);
      const code = reviewTarget.bookingCode;
      setReviewTarget(null);
      setReviewComment('');
      setReviewRating(5);
      setBanner({
        type: 'success',
        message: `Verified review submitted for ${code}!`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not submit review.'),
      });
    } finally {
      setReviewBusy(false);
    }
  };

  const handleOpenDispute = async () => {
    if (!disputeTarget) return;
    const parsed = createDisputeSchema.safeParse({ reason: disputeReason.trim() });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: 'Dispute explanation must be at least 10 characters.',
      });
      return;
    }
    setDisputeBusy(true);
    try {
      await mobileApi.post(`/api/v1/bookings/${disputeTarget.id}/dispute`, parsed.data);
      const code = disputeTarget.bookingCode;
      setDisputeTarget(null);
      setDisputeReason('');
      setBanner({
        type: 'info',
        message: `Dispute opened for ${code}. Admin team notified.`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to open dispute.'),
      });
    } finally {
      setDisputeBusy(false);
    }
  };

  const filteredBookings = useMemo(() => {
    if (bookingFilter === 'UPCOMING') {
      return bookings.filter((b) =>
        ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status),
      );
    }
    if (bookingFilter === 'COMPLETED') {
      return bookings.filter((b) => b.status === 'COMPLETED');
    }
    return bookings;
  }, [bookings, bookingFilter]);

  const cancelRefundPreview = useMemo(() => {
    if (!cancelTarget || cancelTarget.status === 'PENDING_PAYMENT') return null;
    const hoursUntilStart =
      (new Date(cancelTarget.startTime).getTime() - Date.now()) / (60 * 60 * 1000);
    return calculateCancellationRefund({
      totalPaidMinor: cancelTarget.totalPaidMinor,
      hoursUntilStart,
      cancelledBy: 'STUDENT',
    });
  }, [cancelTarget]);

  const renderTeacherCard = (t: MobileTeacher) => {
    const isFav = favoriteIds.has(t.id);
    const displayRate =
      t.currency === currency
        ? t.hourlyRateMinor
        : convertMinorCurrency(t.hourlyRateMinor, t.currency, currency);

    return (
      <View key={t.id} style={styles.card}>
        <View style={styles.rowBetween}>
          <View style={{ flex: 1 }}>
            <Text style={styles.cardTitle}>{t.user.name}</Text>
            <Text style={styles.cardSub}>{t.headline}</Text>
          </View>
          <Pressable
            style={[styles.favBtn, isFav && styles.favBtnActive]}
            onPress={() => void toggleFavorite(t)}
          >
            <Text style={[styles.favIcon, isFav && { color: '#fb7185' }]}>
              {isFav ? '♥' : '♡'}
            </Text>
          </Pressable>
        </View>

        <View style={styles.tagsRow}>
          <StatusBadge label={t.teachingMode} tone="cyan" />
          {t.subjects.slice(0, 3).map((s) => (
            <View key={s.subjectId} style={styles.subjectChip}>
              <Text style={styles.subjectChipText}>{s.subject.name}</Text>
            </View>
          ))}
        </View>

        <View style={styles.rowBetween}>
          <Text style={styles.price}>
            {formatMoney(displayRate, currency, { compact: true })}/hr • {t.city}
          </Text>
          <Text style={styles.ratingText}>
            ★ {t.averageRating.toFixed(1)} ({t.totalReviews}) • {t.totalCompletedHours}h
          </Text>
        </View>

        <Pressable style={styles.btn} onPress={() => openBookModal(t)}>
          <Text style={styles.btnText}>Configure & Book</Text>
        </Pressable>
      </View>
    );
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.emerald} />
      }
      keyboardShouldPersistTaps="handled"
    >
      <PortalHeader
        title="Student Hub"
        unreadCount={unreadCount}
        onOpenNotifications={() => setShowNotifications(true)}
      />

      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      )}

      {/* Wallet + Currency Card */}
      <View style={styles.walletCard}>
        <View style={styles.rowBetween}>
          <View>
            <Text style={styles.walletLabel}>Sandbox Wallet Balance</Text>
            <Text style={styles.walletAmt}>
              {formatMoney(walletMinor, walletCurrency, { compact: true })}
            </Text>
          </View>
          <View style={{ alignItems: 'flex-end', gap: 6 }}>
            <View style={styles.row}>
              {CURRENCY_CODES.map((c) => (
                <Pressable
                  key={c}
                  onPress={() => setCurrency(c)}
                  style={[styles.currencyPill, currency === c && styles.currencyPillActive]}
                >
                  <Text style={styles.currencyText}>{c}</Text>
                </Pressable>
              ))}
            </View>
            <Pressable style={styles.topupBtn} onPress={() => setShowWalletModal(true)}>
              <Text style={styles.topupBtnText}>+ Top Up Wallet</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Main Navigation Tabs */}
      <View style={styles.tabs}>
        <Pressable
          onPress={() => setTab('explore')}
          style={[styles.tab, tab === 'explore' && styles.tabActive]}
        >
          <Text style={styles.tabText}>Explore</Text>
        </Pressable>
        <Pressable
          onPress={() => setTab('favorites')}
          style={[styles.tab, tab === 'favorites' && styles.tabActive]}
        >
          <Text style={styles.tabText}>Saved ({favorites.length})</Text>
        </Pressable>
        <Pressable
          onPress={() => setTab('bookings')}
          style={[styles.tab, tab === 'bookings' && styles.tabActive]}
        >
          <Text style={styles.tabText}>Bookings ({bookings.length})</Text>
        </Pressable>
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.emerald} style={{ marginVertical: 30 }} />
      ) : tab === 'explore' ? (
        <>
          <TextInput
            style={styles.input}
            placeholder="Search subject, city, or tutor..."
            placeholderTextColor={colors.textDim}
            value={searchQ}
            onChangeText={setSearchQ}
          />

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            {(['ALL', 'ONLINE', 'IN_PERSON', 'HYBRID'] as const).map((m) => (
              <Pressable
                key={m}
                onPress={() => setModeFilter(m)}
                style={[styles.filterPill, modeFilter === m && styles.filterPillActive]}
              >
                <Text style={styles.filterText}>{m.replace('_', ' ')}</Text>
              </Pressable>
            ))}
          </ScrollView>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
            <Pressable
              onPress={() => setSubjectFilter('')}
              style={[styles.filterPill, !subjectFilter && styles.filterPillActive]}
            >
              <Text style={styles.filterText}>All Subjects</Text>
            </Pressable>
            {subjects.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => setSubjectFilter(s.id)}
                style={[styles.filterPill, subjectFilter === s.id && styles.filterPillActive]}
              >
                <Text style={styles.filterText}>{s.name}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {teachers.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardSub}>No verified teachers match your filters.</Text>
            </View>
          ) : (
            teachers.map(renderTeacherCard)
          )}
        </>
      ) : tab === 'favorites' ? (
        favorites.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.cardTitle}>No Saved Tutors Yet</Text>
            <Text style={styles.cardSub}>
              Tap the heart button on any verified tutor to keep them handy for quick re-booking.
            </Text>
            <Pressable style={styles.btn} onPress={() => setTab('explore')}>
              <Text style={styles.btnText}>Browse Verified Tutors</Text>
            </Pressable>
          </View>
        ) : (
          favorites.map(renderTeacherCard)
        )
      ) : (
        <>
          <View style={styles.tabs}>
            {(['ALL', 'UPCOMING', 'COMPLETED'] as const).map((f) => (
              <Pressable
                key={f}
                onPress={() => setBookingFilter(f)}
                style={[styles.chip, bookingFilter === f && styles.tabActive]}
              >
                <Text style={styles.tabText}>{f}</Text>
              </Pressable>
            ))}
          </View>

          {filteredBookings.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.cardSub}>No bookings in this view.</Text>
            </View>
          ) : (
            filteredBookings.map((b) => (
              <View key={b.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.code}>{b.bookingCode}</Text>
                  <StatusBadge label={b.status} />
                </View>

                <Text style={styles.cardTitle}>
                  {b.subject.name} • {b.teacher.user.name}
                </Text>
                <Text style={styles.cardSub}>
                  {formatBookingDateTime(b.startTime)} • {b.durationMinutes}m ({b.sessionCount}x) • {b.mode}
                </Text>
                <View style={styles.rowBetween}>
                  <Text style={styles.price}>
                    Total: {formatMoney(b.totalPaidMinor, b.currency, { compact: true })}
                  </Text>
                  <StatusBadge label={b.escrowStatus} />
                </View>

                {b.mode === 'IN_PERSON' && b.otps.length > 0 && (
                  <View style={styles.otpBox}>
                    <Text style={styles.otpHeader}>Home Visit Check-In OTPs</Text>
                    {b.otps.map((o) => (
                      <Text key={o.otpType} style={styles.otpText}>
                        {o.otpType}: {o.code ?? '••••••'}{' '}
                        {o.verifiedAt ? '✓ Verified' : '(Share with Tutor)'}
                      </Text>
                    ))}
                  </View>
                )}

                {b.sessionNote && (
                  <View style={styles.notesBox}>
                    <Text style={styles.notesTitle}>Teacher Session Notes</Text>
                    <Text style={styles.notesBody}>{b.sessionNote.summary}</Text>
                    {b.sessionNote.homework && (
                      <Text style={styles.homeworkText}>
                        Homework: {b.sessionNote.homework}
                      </Text>
                    )}
                    {b.sessionNote.resourceLinks && b.sessionNote.resourceLinks.length > 0 && (
                      <Text style={styles.resourceText}>
                        Resources: {b.sessionNote.resourceLinks.join(', ')}
                      </Text>
                    )}
                  </View>
                )}

                {b.review && (
                  <View style={styles.reviewBox}>
                    <Text style={styles.ratingText}>
                      Your Rating: {'★'.repeat(b.review.rating)} ({b.review.rating}/5)
                    </Text>
                    <Text style={styles.cardSub}>{b.review.comment}</Text>
                  </View>
                )}

                <View style={styles.actionsWrap}>
                  {b.status === 'PENDING_PAYMENT' && (
                    <Pressable
                      style={[
                        styles.actionBtnPrimary,
                        payingBookingId === b.id && { opacity: 0.6 },
                      ]}
                      disabled={payingBookingId === b.id}
                      onPress={() => void handlePayPendingBooking(b)}
                    >
                      <Text style={styles.btnText}>
                        {payingBookingId === b.id ? 'Paying...' : 'Pay Now'}
                      </Text>
                    </Pressable>
                  )}

                  {b.status === 'CONFIRMED' && (
                    <Pressable
                      style={styles.actionBtnSecondary}
                      onPress={() => {
                        setRescheduleTarget(b);
                        setReschedDate(firstDay);
                        setReschedReason('');
                      }}
                    >
                      <Text style={styles.secondaryBtnText}>Reschedule</Text>
                    </Pressable>
                  )}

                  {['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status) && (
                    <Pressable
                      style={styles.actionBtnDanger}
                      onPress={() => {
                        setCancelTarget(b);
                        setCancelReason('');
                      }}
                    >
                      <Text style={styles.dangerBtnText}>Cancel</Text>
                    </Pressable>
                  )}

                  {b.status === 'COMPLETED' && !b.review && (
                    <Pressable
                      style={styles.actionBtnAmber}
                      onPress={() => {
                        setReviewTarget(b);
                        setReviewRating(5);
                        setReviewComment('');
                      }}
                    >
                      <Text style={styles.darkBtnText}>Rate & Review</Text>
                    </Pressable>
                  )}

                  {['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(b.status) && !b.dispute && (
                    <Pressable
                      style={styles.actionBtnSecondary}
                      onPress={() => {
                        setDisputeTarget(b);
                        setDisputeReason('');
                      }}
                    >
                      <Text style={styles.secondaryBtnText}>Dispute</Text>
                    </Pressable>
                  )}
                </View>
              </View>
            ))
          )}
        </>
      )}

      {/* Full Booking Configuration Modal */}
      <Modal
        visible={Boolean(bookingTeacher)}
        transparent
        animationType="slide"
        onRequestClose={() => setBookingTeacher(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <ScrollView contentContainerStyle={{ gap: 12 }} keyboardShouldPersistTaps="handled">
              <View style={styles.rowBetween}>
                <Text style={styles.modalTitle}>
                  Book {bookingTeacher?.user.name}
                </Text>
                <Pressable onPress={() => setBookingTeacher(null)} style={styles.closePill}>
                  <Text style={styles.closePillText}>Close</Text>
                </Pressable>
              </View>

              {bookingTeacher && (
                <>
                  {/* Subject Selector */}
                  <Text style={styles.fieldLabel}>Subject</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
                    {bookingTeacher.subjects.map((s) => (
                      <Pressable
                        key={s.subjectId}
                        onPress={() => setSelectedSubjectId(s.subjectId)}
                        style={[
                          styles.filterPill,
                          selectedSubjectId === s.subjectId && styles.filterPillActive,
                        ]}
                      >
                        <Text style={styles.filterText}>{s.subject.name}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>

                  {/* 7-Day Date Picker */}
                  <Text style={styles.fieldLabel}>Select Date (Next 7 Days)</Text>
                  <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
                    {next7Days.map((d) => (
                      <Pressable
                        key={d.date}
                        onPress={() => setSelectedDate(d.date)}
                        style={[
                          styles.dayPill,
                          selectedDate === d.date && styles.dayPillActive,
                        ]}
                      >
                        <Text style={styles.dayPillTop}>{d.dayLabel}</Text>
                        <Text style={styles.dayPillSub}>{d.dateLabel}</Text>
                      </Pressable>
                    ))}
                  </ScrollView>

                  {/* Duration Selector */}
                  <Text style={styles.fieldLabel}>Session Duration</Text>
                  <View style={styles.tabs}>
                    {ALLOWED_DURATIONS_MINUTES.map((m) => (
                      <Pressable
                        key={m}
                        onPress={() => setDuration(m)}
                        style={[styles.chip, duration === m && styles.tabActive]}
                      >
                        <Text style={styles.tabText}>{m}m</Text>
                      </Pressable>
                    ))}
                  </View>

                  {/* Live Open Slot Selector */}
                  <Text style={styles.fieldLabel}>
                    Open Slots ({slotsLoading ? '...' : slots.length})
                  </Text>
                  {slotsLoading ? (
                    <ActivityIndicator color={colors.emerald} />
                  ) : slots.length === 0 ? (
                    <Text style={styles.cardSub}>
                      No open slots on {selectedDate} for {duration} mins. Try another day.
                    </Text>
                  ) : (
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
                      {slots.map((sl) => (
                        <Pressable
                          key={sl.startTime}
                          onPress={() => setSelectedSlot(sl)}
                          style={[
                            styles.filterPill,
                            selectedSlot?.startTime === sl.startTime && styles.filterPillActive,
                          ]}
                        >
                          <Text style={styles.filterText}>
                            {formatSlotTime(sl.startTime, sl.label)}
                          </Text>
                        </Pressable>
                      ))}
                    </ScrollView>
                  )}

                  {/* Pack Options */}
                  <Text style={styles.fieldLabel}>Session Pack</Text>
                  <View style={styles.tabs}>
                    {ALLOWED_PACK_HOURS.map((p) => {
                      const discPct =
                        p === 10
                          ? Math.round(bookingTeacher.pack10DiscountBps / 100)
                          : p === 5
                            ? Math.round(bookingTeacher.pack5DiscountBps / 100)
                            : 0;
                      return (
                        <Pressable
                          key={p}
                          onPress={() => setPackCount(p)}
                          style={[styles.chip, packCount === p && styles.tabActive]}
                        >
                          <Text style={styles.tabText}>
                            {p === 1 ? '1x Single' : `${p}-Pack (${discPct}% off)`}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* Mode Selector */}
                  <Text style={styles.fieldLabel}>Teaching Mode</Text>
                  <View style={styles.tabs}>
                    {(['ONLINE', 'IN_PERSON'] as const).map((m) => {
                      const allowed =
                        bookingTeacher.teachingMode === 'HYBRID' ||
                        bookingTeacher.teachingMode === m;
                      return (
                        <Pressable
                          key={m}
                          disabled={!allowed}
                          onPress={() => setMode(m)}
                          style={[
                            styles.chip,
                            mode === m && styles.tabActive,
                            !allowed && { opacity: 0.35 },
                          ]}
                        >
                          <Text style={styles.tabText}>{m.replace('_', ' ')}</Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {mode === 'IN_PERSON' && (
                    <View style={{ gap: 8 }}>
                      <TextInput
                        style={styles.input}
                        value={address}
                        onChangeText={setAddress}
                        placeholder="Home Visit Street Address"
                        placeholderTextColor={colors.textDim}
                      />
                      <TextInput
                        style={styles.input}
                        value={cityInput}
                        onChangeText={setCityInput}
                        placeholder="City"
                        placeholderTextColor={colors.textDim}
                      />
                    </View>
                  )}

                  {/* Promo Code Field */}
                  <Text style={styles.fieldLabel}>Promo Code</Text>
                  <View style={styles.row}>
                    <TextInput
                      style={[styles.input, { flex: 1 }]}
                      placeholder="e.g. WELCOME15 or PACK200"
                      placeholderTextColor={colors.textDim}
                      autoCapitalize="characters"
                      value={promoInput}
                      onChangeText={(txt) => {
                        setPromoInput(txt);
                        if (appliedPromo && txt.trim().toUpperCase() !== appliedPromo.code) {
                          setAppliedPromo(null);
                          setPromoStatus(null);
                        }
                      }}
                    />
                    <Pressable
                      style={styles.applyPromoBtn}
                      onPress={() => void handleApplyPromo()}
                      disabled={promoBusy}
                    >
                      <Text style={styles.btnText}>{promoBusy ? '...' : 'Apply'}</Text>
                    </Pressable>
                  </View>
                  {promoStatus && (
                    <Text
                      style={{
                        color: appliedPromo ? '#34d399' : '#fca5a5',
                        fontSize: 12,
                        fontWeight: '600',
                      }}
                    >
                      {promoStatus}
                    </Text>
                  )}

                  <TextInput
                    style={styles.input}
                    placeholder="Learning notes for tutor (optional)"
                    placeholderTextColor={colors.textDim}
                    value={studentNotes}
                    onChangeText={setStudentNotes}
                  />

                  {/* Live Quote Preview */}
                  {liveQuote && (
                    <View style={styles.quoteBox}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.quoteHeader}>
                          Live Quote Breakdown ({currency})
                        </Text>
                        <View style={styles.row}>
                          {CURRENCY_CODES.map((c) => (
                            <Pressable
                              key={c}
                              onPress={() => setCurrency(c)}
                              style={[
                                styles.currencyPill,
                                currency === c && styles.currencyPillActive,
                              ]}
                            >
                              <Text style={styles.currencyText}>{c}</Text>
                            </Pressable>
                          ))}
                        </View>
                      </View>
                      <View style={styles.rowBetween}>
                        <Text style={styles.quoteRow}>Base Tuition ({packCount}x)</Text>
                        <Text style={styles.quoteVal}>
                          {formatMoney(liveQuote.breakdown.baseTuitionMinor, currency, {
                            compact: true,
                          })}
                        </Text>
                      </View>
                      {liveQuote.breakdown.packDiscountMinor > 0 && (
                        <View style={styles.rowBetween}>
                          <Text style={styles.quoteDiscount}>Pack Savings</Text>
                          <Text style={styles.quoteDiscount}>
                            -
                            {formatMoney(liveQuote.breakdown.packDiscountMinor, currency, {
                              compact: true,
                            })}
                          </Text>
                        </View>
                      )}
                      {liveQuote.breakdown.promoDiscountMinor > 0 && (
                        <View style={styles.rowBetween}>
                          <Text style={styles.quoteDiscount}>
                            Promo ({appliedPromo?.code})
                          </Text>
                          <Text style={styles.quoteDiscount}>
                            -
                            {formatMoney(liveQuote.breakdown.promoDiscountMinor, currency, {
                              compact: true,
                            })}
                          </Text>
                        </View>
                      )}
                      {appliedPromo && !liveQuote.promoEligible && (
                        <Text style={{ color: colors.amber, fontSize: 11 }}>
                          Min order{' '}
                          {formatMoney(appliedPromo.minOrderMinor, currency, { compact: true })}{' '}
                          required for {appliedPromo.code}.
                        </Text>
                      )}
                      <View style={[styles.rowBetween, styles.quoteTotalRow]}>
                        <Text style={styles.quoteTotalLabel}>Total Due (Escrow)</Text>
                        <Text style={styles.quoteTotalVal}>
                          {formatMoney(liveQuote.breakdown.studentTotalMinor, currency, {
                            compact: true,
                          })}
                        </Text>
                      </View>
                      <Text style={styles.cardSub}>
                        Effective hourly rate:{' '}
                        {formatMoney(liveQuote.breakdown.effectiveHourlyMinor, currency, {
                          compact: true,
                        })}
                        /hr
                      </Text>
                    </View>
                  )}

                  {/* Payment Options */}
                  <View style={styles.tabs}>
                    {(['UPI', 'CARD', 'WALLET'] as const).map((pm) => (
                      <Pressable
                        key={pm}
                        onPress={() => setPaymentMethod(pm)}
                        style={[styles.chip, paymentMethod === pm && styles.tabActive]}
                      >
                        <Text style={styles.tabText}>{pm}</Text>
                      </Pressable>
                    ))}
                  </View>

                  <View style={styles.rowBetween}>
                    <Text style={styles.fieldLabel}>Apply Wallet Balance First</Text>
                    <Switch
                      value={useWalletBalance}
                      onValueChange={setUseWalletBalance}
                      trackColor={{ false: colors.surfaceAlt, true: colors.emerald }}
                    />
                  </View>

                  <Pressable
                    style={[styles.btn, (!selectedSlot || bookingBusy) && { opacity: 0.6 }]}
                    onPress={() => void handleConfirmAndPay()}
                    disabled={!selectedSlot || bookingBusy}
                  >
                    <Text style={styles.btnText}>
                      {bookingBusy ? 'Processing Escrow...' : 'Confirm & Pay into Escrow'}
                    </Text>
                  </Pressable>
                </>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Sandbox Wallet Top-Up Modal */}
      <Modal
        visible={showWalletModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowWalletModal(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>Sandbox Wallet Top-Up</Text>
              <Pressable onPress={() => setShowWalletModal(false)} style={styles.closePill}>
                <Text style={styles.closePillText}>Close</Text>
              </Pressable>
            </View>
            <Text style={styles.cardSub}>
              Current Balance: {formatMoney(walletMinor, walletCurrency, { compact: true })}
            </Text>

            <View style={styles.tabs}>
              {[500, 1000, 2500, 5000].map((amt) => (
                <Pressable
                  key={amt}
                  style={styles.chip}
                  onPress={() => void handleTopUp(amt)}
                  disabled={topupBusy}
                >
                  <Text style={styles.tabText}>+{amt}</Text>
                </Pressable>
              ))}
            </View>

            <View style={styles.row}>
              <TextInput
                style={[styles.input, { flex: 1 }]}
                keyboardType="numeric"
                placeholder="Custom amount (major units)"
                placeholderTextColor={colors.textDim}
                value={topupAmountMajor}
                onChangeText={setTopupAmountMajor}
              />
              <Pressable
                style={styles.applyPromoBtn}
                onPress={() => void handleTopUp(Number(topupAmountMajor))}
                disabled={topupBusy}
              >
                <Text style={styles.btnText}>{topupBusy ? '...' : 'Add'}</Text>
              </Pressable>
            </View>

            <Text style={styles.fieldLabel}>Recent Ledger Entries</Text>
            <ScrollView style={{ maxHeight: 200 }} contentContainerStyle={{ gap: 6 }}>
              {ledger.slice(0, 8).map((entry) => (
                <View key={entry.id} style={styles.ledgerRow}>
                  <Text style={styles.ledgerDesc} numberOfLines={1}>
                    {entry.description}
                  </Text>
                  <Text
                    style={{
                      color: entry.direction === 'CREDIT' ? '#34d399' : '#fca5a5',
                      fontWeight: '700',
                      fontSize: 12,
                    }}
                  >
                    {entry.direction === 'CREDIT' ? '+' : '-'}
                    {formatMoney(entry.amountMinor, entry.currency, { compact: true })}
                  </Text>
                </View>
              ))}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Cancel Booking Modal */}
      <Modal
        visible={Boolean(cancelTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setCancelTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Cancel {cancelTarget?.bookingCode}</Text>
            {cancelRefundPreview && cancelTarget && (
              <View style={styles.quoteBox}>
                <Text style={styles.fieldLabel}>
                  Policy Tier: {cancelRefundPreview.tier.replace('_', ' ')}
                </Text>
                <Text style={styles.cardSub}>
                  Estimated Wallet Refund:{' '}
                  {formatMoney(cancelRefundPreview.studentRefundMinor, cancelTarget.currency, {
                    compact: true,
                  })}
                </Text>
              </View>
            )}
            <TextInput
              style={styles.input}
              placeholder="Cancellation reason (min 5 chars)"
              placeholderTextColor={colors.textDim}
              value={cancelReason}
              onChangeText={setCancelReason}
            />
            <View style={styles.row}>
              <Pressable
                style={styles.actionBtnSecondary}
                onPress={() => setCancelTarget(null)}
              >
                <Text style={styles.secondaryBtnText}>Keep Booking</Text>
              </Pressable>
              <Pressable
                style={styles.actionBtnDanger}
                onPress={() => void handleCancelBooking()}
                disabled={cancelBusy}
              >
                <Text style={styles.dangerBtnText}>
                  {cancelBusy ? 'Cancelling...' : 'Confirm Cancel'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Reschedule Modal */}
      <Modal
        visible={Boolean(rescheduleTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setRescheduleTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>
                Reschedule {rescheduleTarget?.bookingCode}
              </Text>
              <Pressable onPress={() => setRescheduleTarget(null)} style={styles.closePill}>
                <Text style={styles.closePillText}>Close</Text>
              </Pressable>
            </View>
            <Text style={styles.cardSub}>
              Confirmed sessions require at least 12 hours notice to reschedule.
            </Text>

            <Text style={styles.fieldLabel}>Pick New Date</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
              {next7Days.map((d) => (
                <Pressable
                  key={d.date}
                  onPress={() => setReschedDate(d.date)}
                  style={[styles.dayPill, reschedDate === d.date && styles.dayPillActive]}
                >
                  <Text style={styles.dayPillTop}>{d.dayLabel}</Text>
                  <Text style={styles.dayPillSub}>{d.dateLabel}</Text>
                </Pressable>
              ))}
            </ScrollView>

            <Text style={styles.fieldLabel}>Available Slots</Text>
            {reschedSlotsLoading ? (
              <ActivityIndicator color={colors.emerald} />
            ) : reschedSlots.length === 0 ? (
              <Text style={styles.cardSub}>No open slots on {reschedDate}.</Text>
            ) : (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
                {reschedSlots.map((sl) => (
                  <Pressable
                    key={sl.startTime}
                    onPress={() => setReschedSlot(sl)}
                    style={[
                      styles.filterPill,
                      reschedSlot?.startTime === sl.startTime && styles.filterPillActive,
                    ]}
                  >
                    <Text style={styles.filterText}>{formatSlotTime(sl.startTime, sl.label)}</Text>
                  </Pressable>
                ))}
              </ScrollView>
            )}

            <TextInput
              style={styles.input}
              placeholder="Reason for reschedule (optional)"
              placeholderTextColor={colors.textDim}
              value={reschedReason}
              onChangeText={setReschedReason}
            />

            <Pressable
              style={[styles.btn, (!reschedSlot || reschedBusy) && { opacity: 0.6 }]}
              onPress={() => void handleReschedule()}
              disabled={!reschedSlot || reschedBusy}
            >
              <Text style={styles.btnText}>
                {reschedBusy ? 'Rescheduling...' : 'Confirm New Slot'}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* Verified Rating / Review Modal */}
      <Modal
        visible={Boolean(reviewTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setReviewTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Rate {reviewTarget?.teacher.user.name}
            </Text>
            <Text style={styles.cardSub}>
              Verified review for {reviewTarget?.bookingCode} ({reviewTarget?.subject.name})
            </Text>
            <View style={styles.tabs}>
              {[1, 2, 3, 4, 5].map((star) => (
                <Pressable
                  key={star}
                  onPress={() => setReviewRating(star)}
                  style={[styles.chip, reviewRating === star && styles.tabActive]}
                >
                  <Text style={styles.tabText}>{star} ★</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
              multiline
              placeholder="Share feedback on teaching clarity and pacing (min 10 chars)"
              placeholderTextColor={colors.textDim}
              value={reviewComment}
              onChangeText={setReviewComment}
            />
            <View style={styles.row}>
              <Pressable
                style={styles.actionBtnSecondary}
                onPress={() => setReviewTarget(null)}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={styles.actionBtnPrimary}
                onPress={() => void handleSubmitReview()}
                disabled={reviewBusy}
              >
                <Text style={styles.btnText}>
                  {reviewBusy ? 'Submitting...' : 'Submit Review'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dispute Modal */}
      <Modal
        visible={Boolean(disputeTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setDisputeTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>Open Dispute • {disputeTarget?.bookingCode}</Text>
            <TextInput
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
              multiline
              placeholder="Describe the issue clearly (min 10 chars)"
              placeholderTextColor={colors.textDim}
              value={disputeReason}
              onChangeText={setDisputeReason}
            />
            <View style={styles.row}>
              <Pressable
                style={styles.actionBtnSecondary}
                onPress={() => setDisputeTarget(null)}
              >
                <Text style={styles.secondaryBtnText}>Close</Text>
              </Pressable>
              <Pressable
                style={styles.actionBtnDanger}
                onPress={() => void handleOpenDispute()}
                disabled={disputeBusy}
              >
                <Text style={styles.dangerBtnText}>
                  {disputeBusy ? 'Submitting...' : 'Submit Dispute'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <NotificationsModal
        visible={showNotifications}
        onClose={() => setShowNotifications(false)}
        onUnreadChange={setUnreadCount}
      />
    </ScrollView>
  );
}

export default function StudentMobileScreen() {
  return (
    <RoleGuard allowedRoles={['STUDENT']}>
      <StudentPortalContent />
    </RoleGuard>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: colors.bg, gap: 12, paddingBottom: 40 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  hScroll: { gap: 8, paddingVertical: 2 },
  walletCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
  },
  walletLabel: { color: colors.textMuted, fontSize: 12 },
  walletAmt: { color: colors.emerald, fontSize: 24, fontWeight: '800', marginTop: 4 },
  currencyPill: {
    paddingHorizontal: 9,
    paddingVertical: 4,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  currencyPillActive: { borderColor: colors.emerald, backgroundColor: colors.emeraldSoft },
  currencyText: { color: colors.text, fontSize: 11, fontWeight: '700' },
  topupBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.emeraldSoft,
    borderWidth: 1,
    borderColor: colors.emeraldBorder,
  },
  topupBtnText: { color: '#34d399', fontSize: 11, fontWeight: '700' },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: {
    flex: 1,
    padding: 11,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  chip: {
    flex: 1,
    padding: 9,
    borderRadius: 10,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: colors.emerald, borderColor: colors.emerald },
  tabText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 12,
    color: '#fff',
  },
  filterPill: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  filterPillActive: {
    backgroundColor: colors.emeraldSoft,
    borderColor: colors.emerald,
  },
  filterText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  cardTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cardSub: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  tagsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  subjectChip: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
  },
  subjectChipText: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  favBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  favBtnActive: {
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  favIcon: { color: colors.textMuted, fontSize: 18 },
  price: { color: colors.amber, fontWeight: '700', fontSize: 13 },
  ratingText: { color: '#fbbf24', fontSize: 12, fontWeight: '700' },
  code: { color: colors.emerald, fontWeight: '700', fontSize: 12 },
  otpBox: {
    backgroundColor: colors.amberSoft,
    borderColor: colors.amberBorder,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    gap: 3,
  },
  otpHeader: { color: '#fbbf24', fontSize: 11, fontWeight: '800' },
  otpText: { color: '#fde68a', fontWeight: '700', fontSize: 13 },
  notesBox: {
    backgroundColor: colors.bg,
    borderColor: colors.borderStrong,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: 10,
    gap: 4,
  },
  notesTitle: { color: colors.cyan, fontSize: 12, fontWeight: '700' },
  notesBody: { color: colors.textSecondary, fontSize: 12, lineHeight: 17 },
  homeworkText: { color: '#34d399', fontSize: 12, fontWeight: '600' },
  resourceText: { color: colors.textMuted, fontSize: 11 },
  reviewBox: {
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    padding: 8,
    gap: 2,
  },
  actionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  actionBtnPrimary: {
    flex: 1,
    minWidth: 100,
    backgroundColor: colors.emerald,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionBtnAmber: {
    flex: 1,
    minWidth: 100,
    backgroundColor: colors.amber,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionBtnSecondary: {
    flex: 1,
    minWidth: 90,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  actionBtnDanger: {
    flex: 1,
    minWidth: 90,
    borderWidth: 1,
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
    padding: 10,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.textSecondary, fontWeight: '700', fontSize: 12 },
  dangerBtnText: { color: '#fca5a5', fontWeight: '700', fontSize: 12 },
  darkBtnText: { color: colors.bg, fontWeight: '800', fontSize: 12 },
  btn: { backgroundColor: colors.emerald, padding: 13, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalSheet: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    width: '100%',
    maxWidth: 520,
    maxHeight: '90%',
    gap: 10,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    width: '100%',
    maxWidth: 440,
    gap: 12,
  },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800', flex: 1 },
  closePill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
  },
  closePillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  fieldLabel: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  dayPill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
    minWidth: 74,
  },
  dayPillActive: { borderColor: colors.emerald, backgroundColor: colors.emeraldSoft },
  dayPillTop: { color: colors.text, fontSize: 12, fontWeight: '700' },
  dayPillSub: { color: colors.textMuted, fontSize: 11 },
  applyPromoBtn: {
    backgroundColor: colors.emerald,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: radius.md,
    justifyContent: 'center',
  },
  quoteBox: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 12,
    gap: 5,
  },
  quoteHeader: { color: colors.text, fontSize: 13, fontWeight: '800', marginBottom: 2 },
  quoteRow: { color: colors.textMuted, fontSize: 12 },
  quoteVal: { color: colors.text, fontSize: 12, fontWeight: '600' },
  quoteDiscount: { color: '#34d399', fontSize: 12, fontWeight: '700' },
  quoteTotalRow: {
    borderTopWidth: 1,
    borderTopColor: colors.border,
    paddingTop: 6,
    marginTop: 4,
  },
  quoteTotalLabel: { color: colors.text, fontSize: 14, fontWeight: '800' },
  quoteTotalVal: { color: colors.emerald, fontSize: 16, fontWeight: '800' },
  ledgerRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 10,
    borderRadius: radius.sm,
    backgroundColor: colors.bg,
    gap: 8,
  },
  ledgerDesc: { color: colors.textSecondary, fontSize: 12, flex: 1 },
});
