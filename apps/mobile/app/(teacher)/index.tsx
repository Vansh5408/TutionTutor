import React, { useCallback, useEffect, useState } from 'react';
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
  CURRENCY_CODES,
  formatMoney,
  payoutRequestSchema,
  sessionNoteSchema,
  TEACHING_MODES,
  teacherProfileUpdateSchema,
  type BookingMode,
  type CurrencyCode,
  type KycStatus,
  type TeachingMode,
} from '@tutorpulse/shared';
import {
  FeedbackBanner,
  NotificationsModal,
  PortalHeader,
  RoleGuard,
  StatusBadge,
} from '../../src/components/ui';
import {
  DAY_NAMES,
  formatBookingDateTime,
  minutesToTimeLabel,
} from '../../src/lib/dates';
import { getErrorMessage, mobileApi } from '../../src/lib/mobile-api';
import { colors, radius } from '../../src/theme/tokens';

interface SubjectItem {
  id: string;
  name: string;
  category: string;
}

interface AvailabilityRuleItem {
  dayOfWeek: number;
  startMinute: number;
  endMinute: number;
  isActive: boolean;
}

interface AvailabilityExceptionItem {
  id: string;
  date: string;
  isUnavailable: boolean;
  reason?: string | null;
}

interface TeacherDocumentItem {
  id: string;
  docType: string;
  originalFilename: string;
  mimeType: string;
  sizeBytes: number;
}

interface TeacherProfileData {
  id: string;
  headline: string;
  bio: string;
  qualifications: string;
  yearsExperience: number;
  hourlyRateMinor: number;
  currency: CurrencyCode;
  teachingMode: TeachingMode;
  city: string;
  locality?: string | null;
  serviceRadiusKm: number;
  pack5DiscountBps: number;
  pack10DiscountBps: number;
  instantBook: boolean;
  languages: string[];
  kycStatus: KycStatus;
  kycNotes?: string | null;
  averageRating: number;
  totalReviews: number;
  totalCompletedHours: number;
  subjects: Array<{ subjectId: string; gradeLevels: string[]; subject: SubjectItem }>;
  documents: TeacherDocumentItem[];
  availabilityRules: AvailabilityRuleItem[];
  availabilityExceptions: AvailabilityExceptionItem[];
}

interface TeacherMobileBooking {
  id: string;
  bookingCode: string;
  mode: BookingMode;
  status: string;
  escrowStatus: string;
  startTime: string;
  durationMinutes: number;
  sessionCount: number;
  teacherNetMinor: number;
  currency: CurrencyCode;
  addressLine?: string | null;
  city?: string | null;
  studentNotes?: string | null;
  subject: { name: string };
  student: { user: { name: string } };
  otps: Array<{ otpType: string; verifiedAt: string | null }>;
  sessionNote?: {
    summary: string;
    homework?: string | null;
    resourceLinks?: string[];
  } | null;
}

interface PayoutItem {
  id: string;
  amountMinor: number;
  currency: CurrencyCode;
  destinationType: string;
  destinationAccount: string;
  status: string;
  referenceId?: string | null;
  adminNotes?: string | null;
  createdAt: string;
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

const TIME_WINDOWS = [
  { label: '09:00–21:00', start: 9 * 60, end: 21 * 60 },
  { label: '09:00–13:00', start: 9 * 60, end: 13 * 60 },
  { label: '14:00–21:00', start: 14 * 60, end: 21 * 60 },
  { label: '17:00–21:00', start: 17 * 60, end: 21 * 60 },
] as const;

function buildDefaultWeek(rules: AvailabilityRuleItem[]): AvailabilityRuleItem[] {
  return [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => {
    const existing = rules.find((r) => r.dayOfWeek === dayOfWeek);
    return existing
      ? {
          dayOfWeek,
          startMinute: existing.startMinute,
          endMinute: existing.endMinute,
          isActive: existing.isActive,
        }
      : { dayOfWeek, startMinute: 9 * 60, endMinute: 21 * 60, isActive: false };
  });
}

function TeacherStudioContent() {
  const [tab, setTab] = useState<'bookings' | 'availability' | 'profile' | 'earnings'>('bookings');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(
    null,
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  const [profile, setProfile] = useState<TeacherProfileData | null>(null);
  const [subjectsCatalog, setSubjectsCatalog] = useState<SubjectItem[]>([]);
  const [bookings, setBookings] = useState<TeacherMobileBooking[]>([]);
  const [availableMinor, setAvailableMinor] = useState(0);
  const [escrowMinor, setEscrowMinor] = useState(0);
  const [walletCurrency, setWalletCurrency] = useState<CurrencyCode>('INR');
  const [payouts, setPayouts] = useState<PayoutItem[]>([]);
  const [ledger, setLedger] = useState<LedgerEntryItem[]>([]);

  // Per-booking OTP map
  const [otpByBooking, setOtpByBooking] = useState<Record<string, string>>({});
  const [otpBusyId, setOtpBusyId] = useState<string | null>(null);

  // Quick Rate & Profile Editor State
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [yearsExperience, setYearsExperience] = useState('1');
  const [hourlyRateMajor, setHourlyRateMajor] = useState('500');
  const [profileCurrency, setProfileCurrency] = useState<CurrencyCode>('INR');
  const [teachingMode, setTeachingMode] = useState<TeachingMode>('HYBRID');
  const [city, setCity] = useState('Bengaluru');
  const [locality, setLocality] = useState('');
  const [serviceRadiusKm, setServiceRadiusKm] = useState('10');
  const [pack5Pct, setPack5Pct] = useState('8');
  const [pack10Pct, setPack10Pct] = useState('15');
  const [instantBook, setInstantBook] = useState(true);
  const [languagesText, setLanguagesText] = useState('English, Hindi');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [profileBusy, setProfileBusy] = useState(false);
  const [kycBusy, setKycBusy] = useState(false);

  // Availability State
  const [weekRules, setWeekRules] = useState<AvailabilityRuleItem[]>(() => buildDefaultWeek([]));
  const [availBusy, setAvailBusy] = useState(false);
  const [exceptionDate, setExceptionDate] = useState('');
  const [exceptionReason, setExceptionReason] = useState('');

  // Session Notes Modal State
  const [noteBooking, setNoteBooking] = useState<TeacherMobileBooking | null>(null);
  const [noteSummary, setNoteSummary] = useState('');
  const [noteHomework, setNoteHomework] = useState('');
  const [noteLinksText, setNoteLinksText] = useState('');
  const [noteBusy, setNoteBusy] = useState(false);

  // Payout Form State
  const [payoutAmountMajor, setPayoutAmountMajor] = useState('500');
  const [destType, setDestType] = useState<'UPI' | 'BANK_TRANSFER'>('UPI');
  const [destAccount, setDestAccount] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  const syncProfileForm = useCallback((p: TeacherProfileData) => {
    setHeadline(p.headline);
    setBio(p.bio);
    setQualifications(p.qualifications);
    setYearsExperience(String(p.yearsExperience));
    setHourlyRateMajor(String(Math.round(p.hourlyRateMinor / 100)));
    setProfileCurrency(p.currency);
    setTeachingMode(p.teachingMode);
    setCity(p.city);
    setLocality(p.locality ?? '');
    setServiceRadiusKm(String(p.serviceRadiusKm));
    setPack5Pct(String(Math.round(p.pack5DiscountBps / 100)));
    setPack10Pct(String(Math.round(p.pack10DiscountBps / 100)));
    setInstantBook(p.instantBook);
    setLanguagesText(p.languages.join(', '));
    setSelectedSubjectIds(p.subjects.map((s) => s.subjectId));
    setWeekRules(buildDefaultWeek(p.availabilityRules));
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [pRes, sRes, bRes, eRes, nRes] = await Promise.all([
        mobileApi.get<{ profile: TeacherProfileData | null }>('/api/v1/teacher/profile'),
        mobileApi.get<{ subjects: SubjectItem[] }>('/api/v1/subjects'),
        mobileApi.get<{ bookings: TeacherMobileBooking[] }>('/api/v1/bookings'),
        mobileApi.get<{
          wallet: {
            availableMinor: number;
            pendingEscrowMinor: number;
            currency: CurrencyCode;
            ledgerEntries?: LedgerEntryItem[];
          } | null;
          payouts: PayoutItem[];
        }>('/api/v1/teacher/earnings'),
        mobileApi
          .get<{ notifications: Array<{ isRead: boolean }>; unreadCount?: number }>(
            '/api/v1/notifications',
          )
          .catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);

      setSubjectsCatalog(sRes.subjects);
      setBookings(bRes.bookings);
      setAvailableMinor(eRes.wallet?.availableMinor ?? 0);
      setEscrowMinor(eRes.wallet?.pendingEscrowMinor ?? 0);
      setWalletCurrency(eRes.wallet?.currency ?? 'INR');
      setLedger(eRes.wallet?.ledgerEntries ?? []);
      setPayouts(eRes.payouts);

      if (pRes.profile) {
        setProfile(pRes.profile);
        syncProfileForm(pRes.profile);
      }

      const nCount =
        typeof nRes.unreadCount === 'number'
          ? nRes.unreadCount
          : nRes.notifications.filter((n) => !n.isRead).length;
      setUnreadCount(nCount);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to load Teacher Studio.'),
      });
    } finally {
      setLoading(false);
    }
  }, [syncProfileForm]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await loadData();
    } finally {
      setRefreshing(false);
    }
  };

  const buildProfilePayload = (overrideRateMinor?: number) => {
    const langs = languagesText
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length >= 2);
    const subjList = selectedSubjectIds.map((subjectId) => {
      const existing = profile?.subjects.find((s) => s.subjectId === subjectId);
      return {
        subjectId,
        gradeLevels: existing?.gradeLevels.length ? existing.gradeLevels : ['All Levels'],
      };
    });

    return {
      headline: headline.trim(),
      bio: bio.trim(),
      qualifications: qualifications.trim(),
      yearsExperience: Math.max(0, Math.round(Number(yearsExperience) || 0)),
      hourlyRateMinor:
        overrideRateMinor ?? Math.round((Number(hourlyRateMajor) || 0) * 100),
      currency: profileCurrency,
      teachingMode,
      city: city.trim(),
      ...(locality.trim() ? { locality: locality.trim() } : {}),
      serviceRadiusKm: Math.min(100, Math.max(1, Math.round(Number(serviceRadiusKm) || 10))),
      pack5DiscountBps: Math.min(3500, Math.max(0, Math.round((Number(pack5Pct) || 0) * 100))),
      pack10DiscountBps: Math.min(4500, Math.max(0, Math.round((Number(pack10Pct) || 0) * 100))),
      instantBook,
      languages: langs,
      subjects: subjList,
    };
  };

  const saveProfile = async (overrideRateMinor?: number) => {
    setBanner(null);
    const candidate = buildProfilePayload(overrideRateMinor);
    const parsed = teacherProfileUpdateSchema.safeParse(candidate);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      setBanner({
        type: 'error',
        message: `${issue?.path.join('.') || 'Profile'}: ${issue?.message ?? 'Check required profile fields.'}`,
      });
      setTab('profile');
      return;
    }

    setProfileBusy(true);
    try {
      await mobileApi.put('/api/v1/teacher/profile', parsed.data);
      setBanner({ type: 'success', message: 'Teacher profile & hourly rate updated.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to update profile.'),
      });
    } finally {
      setProfileBusy(false);
    }
  };

  const rateStep = profile?.currency === 'USD' ? 5 : 100;
  const minRateMajor = profile?.currency === 'USD' ? 10 : 50;

  const quickAdjustRate = (deltaMajor: number) => {
    const currentMajor = Math.round((Number(hourlyRateMajor) || 500) + deltaMajor);
    const clampedMajor = Math.max(minRateMajor, currentMajor);
    setHourlyRateMajor(String(clampedMajor));
    void saveProfile(clampedMajor * 100);
  };

  const handleSubmitKyc = async () => {
    setKycBusy(true);
    setBanner(null);
    try {
      await mobileApi.post('/api/v1/teacher/submit-kyc', {});
      setBanner({
        type: 'success',
        message: 'Profile submitted for Admin KYC review!',
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Cannot submit KYC yet.'),
      });
    } finally {
      setKycBusy(false);
    }
  };

  const saveAvailability = async () => {
    setAvailBusy(true);
    setBanner(null);
    try {
      await mobileApi.put('/api/v1/teacher/availability/rules', {
        rules: weekRules,
      });
      setBanner({ type: 'success', message: 'Weekly availability schedule saved.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to save availability rules.'),
      });
    } finally {
      setAvailBusy(false);
    }
  };

  const addException = async () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(exceptionDate.trim())) {
      setBanner({ type: 'error', message: 'Use YYYY-MM-DD date format (e.g. 2026-12-31).' });
      return;
    }
    try {
      await mobileApi.post('/api/v1/teacher/availability/exceptions', {
        date: exceptionDate.trim(),
        isUnavailable: true,
        ...(exceptionReason.trim() ? { reason: exceptionReason.trim() } : {}),
      });
      setExceptionDate('');
      setExceptionReason('');
      setBanner({ type: 'success', message: 'Blocked date added.' });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not add blocked date.'),
      });
    }
  };

  const deleteException = async (exceptionId: string) => {
    try {
      await mobileApi.delete(`/api/v1/teacher/availability/exceptions/${exceptionId}`);
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not delete exception.'),
      });
    }
  };

  const verifyOtp = async (bookingId: string, otpType: 'START' | 'END') => {
    const code = (otpByBooking[bookingId] ?? '').trim();
    if (!/^\d{6}$/.test(code)) {
      setBanner({ type: 'error', message: 'Enter the 6-digit OTP from the student.' });
      return;
    }
    setOtpBusyId(bookingId);
    setBanner(null);
    try {
      const res = await mobileApi.post<{ message: string }>(
        `/api/v1/bookings/${bookingId}/verify-otp`,
        { otpType, code },
      );
      setOtpByBooking((prev) => ({ ...prev, [bookingId]: '' }));
      setBanner({ type: 'success', message: res.message });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'OTP verification failed.'),
      });
    } finally {
      setOtpBusyId(null);
    }
  };

  const completeOnlineBooking = async (bookingId: string) => {
    setBanner(null);
    try {
      await mobileApi.post(`/api/v1/bookings/${bookingId}/complete`, {});
      setBanner({
        type: 'success',
        message: 'Online session marked completed & escrow released!',
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not complete booking.'),
      });
    }
  };

  const openNotesModal = (b: TeacherMobileBooking) => {
    setNoteBooking(b);
    setNoteSummary(b.sessionNote?.summary ?? '');
    setNoteHomework(b.sessionNote?.homework ?? '');
    setNoteLinksText((b.sessionNote?.resourceLinks ?? []).join('\n'));
  };

  const saveSessionNotes = async () => {
    if (!noteBooking) return;
    const links = noteLinksText
      .split(/[\n,]+/)
      .map((s) => s.trim())
      .filter(Boolean);

    const parsed = sessionNoteSchema.safeParse({
      summary: noteSummary.trim(),
      ...(noteHomework.trim() ? { homework: noteHomework.trim() } : {}),
      ...(links.length > 0 ? { resourceLinks: links } : {}),
    });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Provide valid session notes (min 5 chars) & valid URLs.',
      });
      return;
    }

    setNoteBusy(true);
    try {
      await mobileApi.post(`/api/v1/bookings/${noteBooking.id}/notes`, parsed.data);
      const code = noteBooking.bookingCode;
      setNoteBooking(null);
      setBanner({
        type: 'success',
        message: `Session notes & homework published for ${code}.`,
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to publish session notes.'),
      });
    } finally {
      setNoteBusy(false);
    }
  };

  const requestPayout = async () => {
    setBanner(null);
    const amountMinor = Math.round((Number(payoutAmountMajor) || 0) * 100);
    if (amountMinor > availableMinor) {
      setBanner({
        type: 'error',
        message: 'Requested payout exceeds your available balance.',
      });
      return;
    }

    const parsed = payoutRequestSchema.safeParse({
      amountMinor,
      destinationType: destType,
      destinationAccount: destAccount.trim(),
    });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Minimum payout is 100 major units with valid account.',
      });
      return;
    }

    setPayoutBusy(true);
    try {
      await mobileApi.post('/api/v1/teacher/payouts', parsed.data);
      setDestAccount('');
      setBanner({
        type: 'success',
        message: 'Payout request submitted for Admin settlement!',
      });
      await loadData();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Payout request failed.'),
      });
    } finally {
      setPayoutBusy(false);
    }
  };

  const toggleSubject = (subjectId: string) => {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjectId)
        ? prev.filter((id) => id !== subjectId)
        : [...prev, subjectId],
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
        title="Teacher Studio"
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

      {/* KYC Status + Quick Hourly Rate Card */}
      {profile && (
        <View style={styles.card}>
          <View style={styles.rowBetween}>
            <View style={{ gap: 4 }}>
              <Text style={styles.label}>KYC Verification Status</Text>
              <StatusBadge label={profile.kycStatus} />
            </View>
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={styles.label}>Rating & Hours</Text>
              <Text style={styles.ratingText}>
                ★ {profile.averageRating.toFixed(1)} ({profile.totalReviews}) • {profile.totalCompletedHours}h
              </Text>
            </View>
          </View>

          {profile.kycNotes && (
            <FeedbackBanner type="info" message={`KYC Note: ${profile.kycNotes}`} />
          )}

          {(profile.kycStatus === 'DRAFT' || profile.kycStatus === 'REJECTED') && (
            <Pressable
              style={[styles.btnAmber, kycBusy && { opacity: 0.6 }]}
              onPress={() => void handleSubmitKyc()}
              disabled={kycBusy}
            >
              <Text style={styles.btnDarkText}>
                {kycBusy ? 'Submitting...' : 'Submit Profile for KYC Review'}
              </Text>
            </Pressable>
          )}

          {/* Quick Hourly Rate Toggle */}
          <View style={styles.rateStrip}>
            <View>
              <Text style={styles.label}>Quick Hourly Rate</Text>
              <Text style={styles.rateValue}>
                {formatMoney(profile.hourlyRateMinor, profile.currency, { compact: true })}/hr
              </Text>
            </View>
            <View style={styles.row}>
              <Pressable
                style={styles.stepBtn}
                onPress={() => quickAdjustRate(-rateStep)}
                disabled={profileBusy}
              >
                <Text style={styles.stepText}>-{rateStep}</Text>
              </Pressable>
              <Pressable
                style={styles.stepBtn}
                onPress={() => quickAdjustRate(rateStep)}
                disabled={profileBusy}
              >
                <Text style={styles.stepText}>+{rateStep}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      )}

      {/* Earnings Summary */}
      <View style={styles.row}>
        <View style={styles.statCard}>
          <Text style={styles.label}>Available</Text>
          <Text style={styles.val}>
            {formatMoney(availableMinor, walletCurrency, { compact: true })}
          </Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.label}>In Escrow</Text>
          <Text style={[styles.val, { color: colors.amber }]}>
            {formatMoney(escrowMinor, walletCurrency, { compact: true })}
          </Text>
        </View>
      </View>

      {/* Studio Tabs */}
      <View style={styles.tabs}>
        {(
          [
            ['bookings', `Classes (${bookings.length})`],
            ['availability', 'Schedule'],
            ['profile', 'Profile'],
            ['earnings', 'Payouts'],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tab, tab === key && styles.tabActive]}
          >
            <Text style={styles.tabText}>{label}</Text>
          </Pressable>
        ))}
      </View>

      {loading ? (
        <ActivityIndicator size="large" color={colors.emerald} style={{ marginVertical: 28 }} />
      ) : tab === 'bookings' ? (
        bookings.length === 0 ? (
          <View style={styles.card}>
            <Text style={styles.sub}>No bookings assigned yet.</Text>
          </View>
        ) : (
          bookings.map((b) => {
            const startOtp = b.otps.find((o) => o.otpType === 'START');
            const endOtp = b.otps.find((o) => o.otpType === 'END');
            const otpVal = otpByBooking[b.id] ?? '';

            return (
              <View key={b.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.code}>{b.bookingCode}</Text>
                  <StatusBadge label={b.status} />
                </View>

                <Text style={styles.title}>
                  {b.subject.name} • {b.student.user.name}
                </Text>
                <Text style={styles.sub}>
                  {formatBookingDateTime(b.startTime)} • {b.durationMinutes}m ({b.sessionCount}x) •{' '}
                  {b.mode}
                </Text>
                <Text style={styles.valSmall}>
                  Your Net: {formatMoney(b.teacherNetMinor, b.currency, { compact: true })} •{' '}
                  {b.escrowStatus.replace(/_/g, ' ')}
                </Text>

                {b.mode === 'IN_PERSON' && b.addressLine && (
                  <Text style={styles.sub}>
                    Location: {b.addressLine}, {b.city ?? ''}
                  </Text>
                )}

                {b.mode === 'IN_PERSON' &&
                  ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
                    <View style={styles.otpSection}>
                      <Text style={styles.label}>
                        Home Tuition OTP Verification (Start:{' '}
                        {startOtp?.verifiedAt ? '✓' : 'Pending'} • End:{' '}
                        {endOtp?.verifiedAt ? '✓' : 'Pending'})
                      </Text>
                      <TextInput
                        style={styles.input}
                        placeholder="Enter 6-digit Student OTP"
                        placeholderTextColor={colors.textDim}
                        keyboardType="number-pad"
                        maxLength={6}
                        value={otpVal}
                        onChangeText={(txt) =>
                          setOtpByBooking((prev) => ({ ...prev, [b.id]: txt }))
                        }
                      />
                      <View style={styles.row}>
                        {!startOtp?.verifiedAt ? (
                          <Pressable
                            style={[styles.btnAmber, { flex: 1 }]}
                            onPress={() => void verifyOtp(b.id, 'START')}
                            disabled={otpBusyId === b.id}
                          >
                            <Text style={styles.btnDarkText}>
                              {otpBusyId === b.id ? 'Verifying...' : 'Verify Start OTP'}
                            </Text>
                          </Pressable>
                        ) : (
                          <Pressable
                            style={[styles.btn, { flex: 1 }]}
                            onPress={() => void verifyOtp(b.id, 'END')}
                            disabled={otpBusyId === b.id}
                          >
                            <Text style={styles.btnText}>
                              {otpBusyId === b.id ? 'Verifying...' : 'Verify End OTP'}
                            </Text>
                          </Pressable>
                        )}
                      </View>
                    </View>
                  )}

                {b.mode === 'ONLINE' &&
                  ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
                    <Pressable
                      style={styles.btn}
                      onPress={() => void completeOnlineBooking(b.id)}
                    >
                      <Text style={styles.btnText}>Mark Online Session Complete</Text>
                    </Pressable>
                  )}

                <Pressable style={styles.secondaryBtn} onPress={() => openNotesModal(b)}>
                  <Text style={styles.secondaryBtnText}>
                    {b.sessionNote
                      ? 'Edit Session Notes & Homework'
                      : 'Publish Session Notes & Homework'}
                  </Text>
                </Pressable>
              </View>
            );
          })
        )
      ) : tab === 'availability' ? (
        <>
          <View style={styles.card}>
            <Text style={styles.title}>Weekly Availability Rules</Text>
            <Text style={styles.sub}>
              Toggle each day active and select your open teaching hours (UTC).
            </Text>

            {weekRules.map((rule) => (
              <View key={rule.dayOfWeek} style={styles.dayRow}>
                <View style={styles.rowBetween}>
                  <View style={styles.row}>
                    <Switch
                      value={rule.isActive}
                      onValueChange={(val) =>
                        setWeekRules((prev) =>
                          prev.map((r) =>
                            r.dayOfWeek === rule.dayOfWeek ? { ...r, isActive: val } : r,
                          ),
                        )
                      }
                      trackColor={{ false: colors.surfaceAlt, true: colors.emerald }}
                    />
                    <Text style={styles.dayName}>
                      {DAY_NAMES[rule.dayOfWeek] ?? 'Day'}
                    </Text>
                  </View>
                  <Text style={styles.dayWindow}>
                    {rule.isActive
                      ? `${minutesToTimeLabel(rule.startMinute)} – ${minutesToTimeLabel(rule.endMinute)}`
                      : 'Off'}
                  </Text>
                </View>

                {rule.isActive && (
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={{ gap: 6, marginTop: 6 }}
                  >
                    {TIME_WINDOWS.map((w) => {
                      const activeWin =
                        rule.startMinute === w.start && rule.endMinute === w.end;
                      return (
                        <Pressable
                          key={w.label}
                          onPress={() =>
                            setWeekRules((prev) =>
                              prev.map((r) =>
                                r.dayOfWeek === rule.dayOfWeek
                                  ? { ...r, startMinute: w.start, endMinute: w.end }
                                  : r,
                              ),
                            )
                          }
                          style={[
                            styles.windowPill,
                            activeWin && styles.windowPillActive,
                          ]}
                        >
                          <Text style={styles.windowText}>{w.label}</Text>
                        </Pressable>
                      );
                    })}
                  </ScrollView>
                )}
              </View>
            ))}

            <Pressable
              style={[styles.btn, availBusy && { opacity: 0.6 }]}
              onPress={() => void saveAvailability()}
              disabled={availBusy}
            >
              <Text style={styles.btnText}>
                {availBusy ? 'Saving...' : 'Save Weekly Schedule'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>Blocked Dates / Exceptions</Text>
            <TextInput
              style={styles.input}
              placeholder="Date to block (YYYY-MM-DD)"
              placeholderTextColor={colors.textDim}
              value={exceptionDate}
              onChangeText={setExceptionDate}
            />
            <TextInput
              style={styles.input}
              placeholder="Reason (optional)"
              placeholderTextColor={colors.textDim}
              value={exceptionReason}
              onChangeText={setExceptionReason}
            />
            <Pressable style={styles.secondaryBtn} onPress={() => void addException()}>
              <Text style={styles.secondaryBtnText}>+ Block Date</Text>
            </Pressable>

            {(profile?.availabilityExceptions ?? []).map((ex) => (
              <View key={ex.id} style={styles.exRow}>
                <View>
                  <Text style={styles.dayName}>{ex.date}</Text>
                  <Text style={styles.sub}>{ex.reason ?? 'Unavailable'}</Text>
                </View>
                <Pressable
                  style={styles.deleteBtn}
                  onPress={() => void deleteException(ex.id)}
                >
                  <Text style={styles.deleteText}>Remove</Text>
                </Pressable>
              </View>
            ))}
          </View>
        </>
      ) : tab === 'profile' ? (
        <View style={styles.card}>
          <Text style={styles.title}>Edit Teacher Profile</Text>

          <Text style={styles.label}>Headline (min 10 chars)</Text>
          <TextInput
            style={styles.input}
            value={headline}
            onChangeText={setHeadline}
            placeholder="Headline"
            placeholderTextColor={colors.textDim}
          />

          <Text style={styles.label}>Bio (min 30 chars)</Text>
          <TextInput
            style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
            multiline
            value={bio}
            onChangeText={setBio}
            placeholder="Teaching background and style"
            placeholderTextColor={colors.textDim}
          />

          <Text style={styles.label}>Qualifications</Text>
          <TextInput
            style={styles.input}
            value={qualifications}
            onChangeText={setQualifications}
            placeholder="Degree / Certifications"
            placeholderTextColor={colors.textDim}
          />

          <View style={styles.row}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>Hourly Rate ({profileCurrency})</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={hourlyRateMajor}
                onChangeText={setHourlyRateMajor}
              />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>Years Exp.</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={yearsExperience}
                onChangeText={setYearsExperience}
              />
            </View>
          </View>

          <Text style={styles.label}>Currency</Text>
          <View style={styles.row}>
            {CURRENCY_CODES.map((c) => (
              <Pressable
                key={c}
                onPress={() => setProfileCurrency(c)}
                style={[styles.chip, profileCurrency === c && styles.tabActive]}
              >
                <Text style={styles.tabText}>{c}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={styles.label}>Teaching Mode</Text>
          <View style={styles.row}>
            {TEACHING_MODES.map((m) => (
              <Pressable
                key={m}
                onPress={() => setTeachingMode(m)}
                style={[styles.chip, teachingMode === m && styles.tabActive]}
              >
                <Text style={styles.tabText}>{m.replace('_', ' ')}</Text>
              </Pressable>
            ))}
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>City</Text>
              <TextInput style={styles.input} value={city} onChangeText={setCity} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>Locality</Text>
              <TextInput style={styles.input} value={locality} onChangeText={setLocality} />
            </View>
          </View>

          <View style={styles.row}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>5-Pack Disc %</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={pack5Pct}
                onChangeText={setPack5Pct}
              />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>10-Pack Disc %</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={pack10Pct}
                onChangeText={setPack10Pct}
              />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={styles.label}>Radius (km)</Text>
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                value={serviceRadiusKm}
                onChangeText={setServiceRadiusKm}
              />
            </View>
          </View>

          <Text style={styles.label}>Languages (comma separated)</Text>
          <TextInput
            style={styles.input}
            value={languagesText}
            onChangeText={setLanguagesText}
          />

          <View style={styles.rowBetween}>
            <Text style={styles.label}>Instant Book Enabled</Text>
            <Switch
              value={instantBook}
              onValueChange={setInstantBook}
              trackColor={{ false: colors.surfaceAlt, true: colors.emerald }}
            />
          </View>

          <Text style={styles.label}>Subjects Taught (tap to toggle)</Text>
          <View style={styles.tagsWrap}>
            {subjectsCatalog.map((subj) => {
              const active = selectedSubjectIds.includes(subj.id);
              return (
                <Pressable
                  key={subj.id}
                  onPress={() => toggleSubject(subj.id)}
                  style={[styles.subjectPill, active && styles.subjectPillActive]}
                >
                  <Text style={styles.subjectPillText}>
                    {active ? '✓ ' : ''}
                    {subj.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <Pressable
            style={[styles.btn, profileBusy && { opacity: 0.6 }]}
            onPress={() => void saveProfile()}
            disabled={profileBusy}
          >
            <Text style={styles.btnText}>
              {profileBusy ? 'Saving...' : 'Save Teacher Profile'}
            </Text>
          </Pressable>

          <Text style={[styles.label, { marginTop: 6 }]}>
            KYC Documents ({profile?.documents.length ?? 0})
          </Text>
          {(profile?.documents ?? []).map((doc) => (
            <Text key={doc.id} style={styles.sub}>
              • {doc.docType}: {doc.originalFilename}
            </Text>
          ))}
        </View>
      ) : (
        <>
          <View style={styles.card}>
            <Text style={styles.title}>Request Payout</Text>
            <Text style={styles.sub}>
              Minimum withdrawal: 100 {walletCurrency}. Available:{' '}
              {formatMoney(availableMinor, walletCurrency, { compact: true })}
            </Text>

            <View style={styles.row}>
              {(['UPI', 'BANK_TRANSFER'] as const).map((dt) => (
                <Pressable
                  key={dt}
                  onPress={() => setDestType(dt)}
                  style={[styles.chip, destType === dt && styles.tabActive]}
                >
                  <Text style={styles.tabText}>{dt.replace('_', ' ')}</Text>
                </Pressable>
              ))}
            </View>

            <TextInput
              style={styles.input}
              keyboardType="numeric"
              placeholder="Amount (major units, e.g. 500)"
              placeholderTextColor={colors.textDim}
              value={payoutAmountMajor}
              onChangeText={setPayoutAmountMajor}
            />

            <TextInput
              style={styles.input}
              placeholder={
                destType === 'UPI'
                  ? 'UPI ID (e.g. teacher@okaxis)'
                  : 'Bank Account & IFSC'
              }
              placeholderTextColor={colors.textDim}
              value={destAccount}
              onChangeText={setDestAccount}
            />

            <Pressable
              style={[styles.btn, payoutBusy && { opacity: 0.6 }]}
              onPress={() => void requestPayout()}
              disabled={payoutBusy}
            >
              <Text style={styles.btnText}>
                {payoutBusy ? 'Submitting...' : 'Submit Payout Request'}
              </Text>
            </Pressable>
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>Payout Requests ({payouts.length})</Text>
            {payouts.length === 0 ? (
              <Text style={styles.sub}>No payout requests yet.</Text>
            ) : (
              payouts.map((p) => (
                <View key={p.id} style={styles.payoutRow}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.dayName}>
                      {formatMoney(p.amountMinor, p.currency, { compact: true })} •{' '}
                      {p.destinationType}
                    </Text>
                    <Text style={styles.sub}>{p.destinationAccount}</Text>
                    {p.referenceId && (
                      <Text style={styles.code}>Ref: {p.referenceId}</Text>
                    )}
                    {p.adminNotes && (
                      <Text style={styles.sub}>Note: {p.adminNotes}</Text>
                    )}
                  </View>
                  <StatusBadge label={p.status} />
                </View>
              ))
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>Recent Wallet Ledger</Text>
            {ledger.length === 0 ? (
              <Text style={styles.sub}>No ledger activity yet.</Text>
            ) : (
              ledger.slice(0, 12).map((entry) => (
                <View key={entry.id} style={styles.payoutRow}>
                  <Text style={[styles.sub, { flex: 1 }]} numberOfLines={1}>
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
              ))
            )}
          </View>
        </>
      )}

      {/* Session Notes & Homework Publisher Modal */}
      <Modal
        visible={Boolean(noteBooking)}
        transparent
        animationType="slide"
        onRequestClose={() => setNoteBooking(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Session Notes • {noteBooking?.bookingCode}
            </Text>
            <Text style={styles.label}>Lesson Summary (min 5 chars)</Text>
            <TextInput
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
              multiline
              placeholder="Topics covered and student progress..."
              placeholderTextColor={colors.textDim}
              value={noteSummary}
              onChangeText={setNoteSummary}
            />
            <Text style={styles.label}>Homework Assignment (optional)</Text>
            <TextInput
              style={[styles.input, { minHeight: 65, textAlignVertical: 'top' }]}
              multiline
              placeholder="Practice problems or reading..."
              placeholderTextColor={colors.textDim}
              value={noteHomework}
              onChangeText={setNoteHomework}
            />
            <Text style={styles.label}>Resource URLs (one per line, optional)</Text>
            <TextInput
              style={[styles.input, { minHeight: 55, textAlignVertical: 'top' }]}
              multiline
              autoCapitalize="none"
              placeholder="https://..."
              placeholderTextColor={colors.textDim}
              value={noteLinksText}
              onChangeText={setNoteLinksText}
            />
            <View style={styles.row}>
              <Pressable
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => setNoteBooking(null)}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, { flex: 1 }]}
                onPress={() => void saveSessionNotes()}
                disabled={noteBusy}
              >
                <Text style={styles.btnText}>
                  {noteBusy ? 'Publishing...' : 'Publish Notes'}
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

export default function TeacherMobileScreen() {
  return (
    <RoleGuard allowedRoles={['TEACHER']}>
      <TeacherStudioContent />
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
  statCard: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  label: { color: colors.textMuted, fontSize: 12, fontWeight: '600' },
  val: { color: colors.emerald, fontSize: 20, fontWeight: '800', marginTop: 4 },
  valSmall: { color: colors.emerald, fontSize: 12, fontWeight: '700' },
  ratingText: { color: '#fbbf24', fontSize: 13, fontWeight: '700', marginTop: 2 },
  rateStrip: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 12,
    marginTop: 4,
  },
  rateValue: { color: colors.text, fontSize: 16, fontWeight: '800', marginTop: 2 },
  stepBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  stepText: { color: colors.text, fontWeight: '700', fontSize: 12 },
  tabs: { flexDirection: 'row', gap: 6 },
  tab: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chip: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
    alignItems: 'center',
  },
  tabActive: { backgroundColor: colors.emerald, borderColor: colors.emerald },
  tabText: { color: '#fff', fontWeight: '700', fontSize: 11 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  code: { color: colors.emerald, fontSize: 12, fontWeight: '700' },
  title: { color: '#fff', fontSize: 16, fontWeight: '700' },
  sub: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 12,
    color: '#fff',
  },
  otpSection: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.amberBorder,
    padding: 10,
    gap: 8,
  },
  btn: {
    backgroundColor: colors.emerald,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnAmber: {
    backgroundColor: colors.amber,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  btnDarkText: { color: colors.bg, fontWeight: '800', fontSize: 12 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 11,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.textSecondary, fontWeight: '700', fontSize: 12 },
  dayRow: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 10,
  },
  dayName: { color: colors.text, fontSize: 13, fontWeight: '700' },
  dayWindow: { color: colors.emerald, fontSize: 12, fontWeight: '700' },
  windowPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  windowPillActive: { borderColor: colors.emerald, backgroundColor: colors.emeraldSoft },
  windowText: { color: colors.textSecondary, fontSize: 11, fontWeight: '600' },
  exRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.sm,
    padding: 10,
  },
  deleteBtn: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.sm,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: colors.roseBorder,
  },
  deleteText: { color: '#fca5a5', fontSize: 11, fontWeight: '700' },
  tagsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  subjectPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  subjectPillActive: { borderColor: colors.emerald, backgroundColor: colors.emeraldSoft },
  subjectPillText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  payoutRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    padding: 10,
    gap: 8,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    width: '100%',
    maxWidth: 460,
    gap: 10,
  },
  modalTitle: { color: colors.text, fontSize: 17, fontWeight: '800' },
});
