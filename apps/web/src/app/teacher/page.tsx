'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  BadgeCheck,
  BookOpen,
  Calendar,
  CheckCircle2,
  Download,
  FileUp,
  KeyRound,
  Send,
  Video,
  Wallet,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { API_BASE_URL, webApi, type SubjectItem } from '@/lib/api';

interface TeacherBooking {
  id: string;
  bookingCode: string;
  startTime: string;
  durationMinutes: number;
  mode: 'ONLINE' | 'IN_PERSON';
  status: string;
  escrowStatus: string;
  teacherNetMinor: number;
  currency: 'INR' | 'USD';
  addressLine?: string | null;
  city?: string | null;
  subject: { name: string };
  student: { user: { name: string; email: string } };
  otps: Array<{ otpType: 'START' | 'END'; verifiedAt: string | null }>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export default function TeacherPortalPage() {
  const { user, loadingUser, formatDisplayMoney, notify } = useApp();
  const [tab, setTab] = useState<'sessions' | 'availability' | 'profile' | 'earnings'>('sessions');
  const [bookings, setBookings] = useState<TeacherBooking[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [profile, setProfile] = useState<{
    id: string;
    headline: string;
    bio: string;
    qualifications: string;
    yearsExperience: number;
    hourlyRateMinor: number;
    currency: 'INR' | 'USD';
    teachingMode: 'ONLINE' | 'IN_PERSON' | 'HYBRID';
    city: string;
    locality?: string;
    pack5DiscountBps: number;
    pack10DiscountBps: number;
    languages: string[];
    kycStatus: string;
    kycNotes?: string | null;
    documents: Array<{ id: string; docType: string; originalFilename: string; createdAt: string }>;
    subjects: Array<{ subjectId: string; gradeLevels: string[] }>;
    availabilityRules: Array<{ dayOfWeek: number; startMinute: number; endMinute: number; isActive: boolean }>;
  } | null>(null);

  const [earnings, setEarnings] = useState<{
    wallet: {
      availableMinor: number;
      pendingEscrowMinor: number;
      currency: 'INR' | 'USD';
      ledgerEntries: Array<{
        id: string;
        entryType: string;
        direction: 'CREDIT' | 'DEBIT';
        amountMinor: number;
        description: string;
        createdAt: string;
      }>;
    } | null;
    payouts: Array<{
      id: string;
      amountMinor: number;
      destinationType: string;
      destinationAccount: string;
      status: string;
      referenceId?: string | null;
      createdAt: string;
    }>;
  } | null>(null);

  // Form states
  const [headline, setHeadline] = useState('');
  const [bio, setBio] = useState('');
  const [qualifications, setQualifications] = useState('');
  const [yearsExperience, setYearsExperience] = useState(2);
  const [hourlyRateRupees, setHourlyRateRupees] = useState(600);
  const [teachingMode, setTeachingMode] = useState<'ONLINE' | 'IN_PERSON' | 'HYBRID'>('HYBRID');
  const [city, setCity] = useState('Bengaluru');
  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [weeklyDays, setWeeklyDays] = useState<number[]>([1, 2, 3, 4, 5, 6]);
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(21);

  const [payoutAmountRupees, setPayoutAmountRupees] = useState(500);
  const [payoutType, setPayoutType] = useState<'UPI' | 'BANK_TRANSFER'>('UPI');
  const [payoutAccount, setPayoutAccount] = useState('');

  const [otpModal, setOtpModal] = useState<{ bookingId: string; otpType: 'START' | 'END' } | null>(null);
  const [otpCode, setOtpCode] = useState('');

  const [notesBookingId, setNotesBookingId] = useState<string | null>(null);
  const [summaryText, setSummaryText] = useState('');
  const [homeworkText, setHomeworkText] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [pRes, bRes, sRes, eRes] = await Promise.all([
        webApi.get<{ profile: typeof profile }>('/api/v1/teacher/profile'),
        webApi.get<{ bookings: TeacherBooking[] }>('/api/v1/bookings'),
        webApi.get<{ subjects: SubjectItem[] }>('/api/v1/subjects'),
        webApi.get<typeof earnings>('/api/v1/teacher/earnings'),
      ]);
      setProfile(pRes.profile);
      setBookings(bRes.bookings);
      setSubjects(sRes.subjects);
      setEarnings(eRes);

      if (pRes.profile) {
        setHeadline(pRes.profile.headline);
        setBio(pRes.profile.bio);
        setQualifications(pRes.profile.qualifications);
        setYearsExperience(pRes.profile.yearsExperience);
        setHourlyRateRupees(Math.round(pRes.profile.hourlyRateMinor / 100));
        setTeachingMode(pRes.profile.teachingMode);
        setCity(pRes.profile.city);
        setSelectedSubjectIds(pRes.profile.subjects.map((s) => s.subjectId));
        if (pRes.profile.availabilityRules.length > 0) {
          setWeeklyDays(pRes.profile.availabilityRules.filter((r) => r.isActive).map((r) => r.dayOfWeek));
          setStartHour(Math.floor((pRes.profile.availabilityRules[0]?.startMinute ?? 540) / 60));
          setEndHour(Math.floor((pRes.profile.availabilityRules[0]?.endMinute ?? 1260) / 60));
        }
      }
    } catch {
      // ignore if unauthorized
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'TEACHER') void loadAll();
  }, [user, loadAll]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await webApi.put('/api/v1/teacher/profile', {
        headline,
        bio,
        qualifications: qualifications || 'Verified Graduate Educator',
        yearsExperience,
        hourlyRateMinor: hourlyRateRupees * 100,
        currency: 'INR',
        teachingMode,
        city,
        serviceRadiusKm: 10,
        pack5DiscountBps: 800,
        pack10DiscountBps: 1500,
        instantBook: true,
        languages: ['English', 'Hindi'],
        subjects: selectedSubjectIds.map((sid) => ({
          subjectId: sid,
          gradeLevels: ['Class 8-12', 'College'],
        })),
      });
      notify('success', 'Teacher profile saved.');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to save profile.');
    }
  };

  const handleUploadDoc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const formData = new FormData();
    formData.append('docType', 'GOVERNMENT_ID_AND_DEGREE');
    formData.append('file', file);
    try {
      await webApi.post('/api/v1/teacher/documents', formData);
      notify('success', 'Document verified (magic-byte check passed) & uploaded securely.');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Document rejected.');
    }
  };

  const handleSubmitKyc = async () => {
    try {
      await webApi.post('/api/v1/teacher/submit-kyc', {});
      notify('success', 'Submitted for Admin KYC review!');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not submit KYC.');
    }
  };

  const handleSaveAvailability = async () => {
    try {
      await webApi.put('/api/v1/teacher/availability/rules', {
        rules: weeklyDays.map((dayOfWeek) => ({
          dayOfWeek,
          startMinute: startHour * 60,
          endMinute: endHour * 60,
          isActive: true,
        })),
      });
      notify('success', 'Weekly availability schedule updated!');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to update schedule.');
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpModal) return;
    try {
      const res = await webApi.post<{ message: string }>(
        `/api/v1/bookings/${otpModal.bookingId}/verify-otp`,
        { otpType: otpModal.otpType, code: otpCode },
      );
      notify('success', res.message);
      setOtpModal(null);
      setOtpCode('');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'OTP verification failed.');
    }
  };

  const handleCompleteOnline = async (bookingId: string) => {
    try {
      await webApi.post(`/api/v1/bookings/${bookingId}/complete`, {});
      notify('success', 'Session completed & escrow released to your wallet!');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to complete session.');
    }
  };

  const handleSaveNotes = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!notesBookingId) return;
    try {
      await webApi.post(`/api/v1/bookings/${notesBookingId}/notes`, {
        summary: summaryText,
        homework: homeworkText || undefined,
      });
      notify('success', 'Session notes & homework published to Student.');
      setNotesBookingId(null);
      setSummaryText('');
      setHomeworkText('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not save notes.');
    }
  };

  const handlePayoutRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await webApi.post('/api/v1/teacher/payouts', {
        amountMinor: payoutAmountRupees * 100,
        destinationType: payoutType,
        destinationAccount: payoutAccount,
      });
      notify('success', 'Payout request submitted for Admin approval.');
      setPayoutAccount('');
      void loadAll();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payout request failed.');
    }
  };

  const exportCsv = () => {
    if (!earnings?.wallet?.ledgerEntries) return;
    const rows = [
      ['Date', 'Type', 'Direction', 'AmountMinor', 'Description'],
      ...earnings.wallet.ledgerEntries.map((e) => [
        e.createdAt,
        e.entryType,
        e.direction,
        String(e.amountMinor),
        `"${e.description.replace(/"/g, '""')}"`,
      ]),
    ];
    const blob = new Blob([rows.map((r) => r.join(',')).join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tutorpulse-earnings.csv';
    a.click();
  };

  if (loadingUser) {
    return <div className="p-12 text-center text-sm text-slate-500">Loading Teacher Studio...</div>;
  }

  if (!user || user.role !== 'TEACHER') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold">Teacher Studio Access Required</h1>
        <p className="text-sm text-slate-500">Sign in with a Teacher account to manage KYC, hourly schedule, doorstep OTP check-ins, and earnings.</p>
        <Link href="/login" className="inline-block px-6 py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-3xl font-extrabold">Teacher Studio</h1>
            <span
              className={`px-3 py-1 rounded-full text-xs font-bold ${
                profile?.kycStatus === 'APPROVED'
                  ? 'bg-emerald-500/15 text-emerald-500'
                  : profile?.kycStatus === 'PENDING_REVIEW'
                    ? 'bg-amber-500/15 text-amber-500'
                    : 'bg-rose-500/15 text-rose-500'
              }`}
            >
              KYC: {profile?.kycStatus ?? 'DRAFT'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-0.5">
            {user.name} • Hourly Rate: {profile ? formatDisplayMoney(profile.hourlyRateMinor, profile.currency) : '—'}
          </p>
        </div>

        <div className="flex gap-2 flex-wrap">
          {(['sessions', 'availability', 'profile', 'earnings'] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTab(t)}
              className={`px-4 py-2 rounded-xl text-xs font-bold capitalize ${
                tab === t
                  ? 'bg-emerald-500 text-white'
                  : 'border border-slate-200 dark:border-slate-800 text-slate-500'
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {profile && profile.kycStatus !== 'APPROVED' && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-sm">
          <div>
            <strong>KYC Status: {profile.kycStatus}</strong> —{' '}
            {profile.kycNotes ??
              'Complete your profile, upload an ID/Degree in the Profile tab, and submit for Admin verification to appear publicly.'}
          </div>
          <button
            type="button"
            onClick={() => setTab('profile')}
            className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 font-bold text-xs shrink-0"
          >
            Complete KYC
          </button>
        </div>
      )}

      {/* SESSIONS TAB */}
      {tab === 'sessions' && (
        <div className="space-y-4">
          {bookings.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-slate-500">
              No student bookings yet. Once your KYC is approved and availability is active, students can book you!
            </div>
          ) : (
            bookings.map((b) => {
              const startVerified = b.otps.some((o) => o.otpType === 'START' && o.verifiedAt);
              const endVerified = b.otps.some((o) => o.otpType === 'END' && o.verifiedAt);

              return (
                <div
                  key={b.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-emerald-500">{b.bookingCode}</span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800">
                          {b.status}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500">
                          {b.mode}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold mt-1">
                        {b.subject.name} • Student: {b.student.user.name}
                      </h3>
                      <p className="text-xs text-slate-500">
                        {new Date(b.startTime).toLocaleString()} • {b.durationMinutes} mins
                        {b.addressLine ? ` • Address: ${b.addressLine}, ${b.city ?? ''}` : ''}
                      </p>
                    </div>
                    <div className="md:text-right">
                      <div className="text-lg font-extrabold text-emerald-500">
                        Net: {formatDisplayMoney(b.teacherNetMinor, b.currency)}
                      </div>
                      <div className="text-[11px] text-slate-400">{b.escrowStatus}</div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {b.mode === 'ONLINE' && ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
                      <>
                        <Link
                          href={`/classroom/${b.id}`}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                        >
                          <Video className="h-3.5 w-3.5" /> Start Live Whiteboard
                        </Link>
                        <button
                          type="button"
                          onClick={() => handleCompleteOnline(b.id)}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-500 text-emerald-500 text-xs font-bold"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" /> Mark Session Complete
                        </button>
                      </>
                    )}

                    {b.mode === 'IN_PERSON' && ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
                      <>
                        {!startVerified && (
                          <button
                            type="button"
                            onClick={() => setOtpModal({ bookingId: b.id, otpType: 'START' })}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold"
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Enter Start OTP (Arrival)
                          </button>
                        )}
                        {startVerified && !endVerified && (
                          <button
                            type="button"
                            onClick={() => setOtpModal({ bookingId: b.id, otpType: 'END' })}
                            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                          >
                            <KeyRound className="h-3.5 w-3.5" /> Enter End OTP & Release Payout
                          </button>
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setNotesBookingId(b.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-700 text-xs font-semibold"
                    >
                      <BookOpen className="h-3.5 w-3.5" /> Add Homework & Notes
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {/* AVAILABILITY TAB */}
      {tab === 'availability' && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6">
          <div className="flex items-center gap-2 font-bold text-lg">
            <Calendar className="h-5 w-5 text-emerald-500" /> Weekly Recurring Schedule (UTC)
          </div>
          <div className="flex flex-wrap gap-2">
            {WEEKDAYS.map((day, idx) => {
              const active = weeklyDays.includes(idx);
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() =>
                    setWeeklyDays((prev) =>
                      prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx],
                    )
                  }
                  className={`px-4 py-2.5 rounded-xl text-xs font-bold ${
                    active
                      ? 'bg-emerald-500 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-400'
                  }`}
                >
                  {day}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-md">
            <div>
              <label className="text-xs font-semibold text-slate-500">Daily Start Hour (0-23)</label>
              <input
                type="number"
                min={0}
                max={22}
                value={startHour}
                onChange={(e) => setStartHour(Number(e.target.value))}
                className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500">Daily End Hour (1-24)</label>
              <input
                type="number"
                min={1}
                max={24}
                value={endHour}
                onChange={(e) => setEndHour(Number(e.target.value))}
                className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={handleSaveAvailability}
            className="px-6 py-3 rounded-xl bg-emerald-500 text-white text-sm font-bold"
          >
            Save Weekly Availability
          </button>
        </div>
      )}

      {/* PROFILE & KYC VAULT TAB */}
      {tab === 'profile' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form
            onSubmit={handleSaveProfile}
            className="lg:col-span-7 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <h2 className="text-lg font-bold flex items-center gap-2">
              <BadgeCheck className="h-5 w-5 text-emerald-500" /> Teaching Profile & Rate
            </h2>
            <div>
              <label className="text-xs font-semibold text-slate-500">Headline</label>
              <input
                required
                minLength={10}
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm"
              />
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500">Bio (min 30 chars)</label>
              <textarea
                required
                minLength={30}
                rows={4}
                value={bio}
                onChange={(e) => setBio(e.target.value)}
                className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-slate-500">Qualifications</label>
                <input
                  required
                  value={qualifications}
                  onChange={(e) => setQualifications(e.target.value)}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-500">Experience (years)</label>
                <input
                  type="number"
                  min={0}
                  max={60}
                  value={yearsExperience}
                  onChange={(e) => setYearsExperience(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-500">Hourly Rate (₹)</label>
                <input
                  type="number"
                  min={50}
                  value={hourlyRateRupees}
                  onChange={(e) => setHourlyRateRupees(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-slate-500">Mode</label>
                <select
                  value={teachingMode}
                  onChange={(e) => setTeachingMode(e.target.value as 'ONLINE' | 'IN_PERSON' | 'HYBRID')}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="HYBRID">Hybrid (Online + Home)</option>
                  <option value="ONLINE">Online Only</option>
                  <option value="IN_PERSON">Home Visit Only</option>
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs font-semibold text-slate-500">City</label>
              <input
                required
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-slate-500 block mb-2">
                Subjects You Teach
              </label>
              <div className="flex flex-wrap gap-2">
                {subjects.map((s) => {
                  const selected = selectedSubjectIds.includes(s.id);
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() =>
                        setSelectedSubjectIds((prev) =>
                          prev.includes(s.id) ? prev.filter((x) => x !== s.id) : [...prev, s.id],
                        )
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${
                        selected ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'
                      }`}
                    >
                      {s.name}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              className="px-6 py-3 rounded-xl bg-emerald-500 text-white text-sm font-bold"
            >
              Save Profile
            </button>
          </form>

          <div className="lg:col-span-5 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <h2 className="text-lg font-bold flex items-center gap-2">
              <FileUp className="h-5 w-5 text-amber-500" /> Secure KYC Document Vault
            </h2>
            <p className="text-xs text-slate-500">
              Upload Government ID or Degree certificate (`PNG`, `JPEG`, or `PDF`, max 5 MB). Server enforces magic-byte verification.
            </p>
            <input
              type="file"
              accept=".png,.jpg,.jpeg,.pdf"
              onChange={handleUploadDoc}
              className="block w-full text-xs text-slate-400 file:mr-3 file:py-2 file:px-4 file:rounded-xl file:border-0 file:bg-emerald-500/20 file:text-emerald-400 file:font-semibold"
            />
            <div className="space-y-2">
              {(profile?.documents ?? []).map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between rounded-xl bg-slate-950 p-3 text-xs border border-slate-800"
                >
                  <span className="truncate max-w-[200px]">{doc.originalFilename}</span>
                  <a
                    href={`${API_BASE_URL}/api/v1/teacher/documents/${doc.id}/download`}
                    className="text-emerald-400 font-semibold hover:underline"
                  >
                    Download
                  </a>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={handleSubmitKyc}
              className="w-full py-3 rounded-xl bg-amber-500 text-slate-950 font-bold text-sm"
            >
              Submit Profile & Docs for Admin KYC Review
            </button>
          </div>
        </div>
      )}

      {/* EARNINGS TAB */}
      {tab === 'earnings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="text-xs text-slate-400">Available for Payout</div>
                <div className="text-2xl font-extrabold text-emerald-500 mt-1">
                  {earnings?.wallet
                    ? formatDisplayMoney(earnings.wallet.availableMinor, earnings.wallet.currency)
                    : '—'}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
                <div className="text-xs text-slate-400">Held in Active Escrow</div>
                <div className="text-2xl font-extrabold text-amber-400 mt-1">
                  {earnings?.wallet
                    ? formatDisplayMoney(earnings.wallet.pendingEscrowMinor, earnings.wallet.currency)
                    : '—'}
                </div>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-3">
              <div className="flex justify-between items-center">
                <h3 className="font-bold flex items-center gap-2">
                  <Wallet className="h-4 w-4 text-emerald-500" /> Earnings Ledger
                </h3>
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400 hover:underline"
                >
                  <Download className="h-3.5 w-3.5" /> Export CSV
                </button>
              </div>
              <div className="divide-y divide-slate-800">
                {(earnings?.wallet?.ledgerEntries ?? []).map((item) => (
                  <div key={item.id} className="py-2.5 flex justify-between text-xs">
                    <div>
                      <div className="font-semibold">{item.description}</div>
                      <div className="text-slate-500">{item.entryType}</div>
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        item.direction === 'CREDIT' ? 'text-emerald-400' : 'text-rose-400'
                      }`}
                    >
                      {item.direction === 'CREDIT' ? '+' : '-'}
                      {formatDisplayMoney(item.amountMinor, earnings?.wallet?.currency ?? 'INR')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handlePayoutRequest}
              className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4"
            >
              <h3 className="font-bold">Request Payout</h3>
              <div>
                <label className="text-xs text-slate-400">Amount (₹, min ₹100)</label>
                <input
                  type="number"
                  min={100}
                  value={payoutAmountRupees}
                  onChange={(e) => setPayoutAmountRupees(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs text-slate-400">Method</label>
                <select
                  value={payoutType}
                  onChange={(e) => setPayoutType(e.target.value as 'UPI' | 'BANK_TRANSFER')}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                >
                  <option value="UPI">UPI ID</option>
                  <option value="BANK_TRANSFER">Bank Account / IFSC</option>
                </select>
              </div>
              <div>
                <label className="text-xs text-slate-400">UPI / Account Details</label>
                <input
                  required
                  value={payoutAccount}
                  onChange={(e) => setPayoutAccount(e.target.value)}
                  placeholder="name@okicici or A/C + IFSC"
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <button
                type="submit"
                className="w-full py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm flex items-center justify-center gap-2"
              >
                <Send className="h-4 w-4" /> Submit Withdrawal Request
              </button>
            </form>

            <div className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-2">
              <h4 className="font-bold text-sm">Payout History</h4>
              {(earnings?.payouts ?? []).map((p) => (
                <div key={p.id} className="text-xs flex justify-between py-1.5 border-b border-slate-800 last:border-0">
                  <div>
                    <div className="font-semibold">{p.destinationAccount}</div>
                    <div className="text-slate-500">{p.status}</div>
                  </div>
                  <span className="font-mono font-bold">
                    {formatDisplayMoney(p.amountMinor, 'INR')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* OTP VERIFY MODAL */}
      {otpModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleVerifyOtp}
            className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-lg font-bold">
              Enter Student {otpModal.otpType} OTP
            </h3>
            <p className="text-xs text-slate-400">
              Ask the student for their 6-digit {otpModal.otpType} OTP shown in their portal/app.
            </p>
            <input
              required
              maxLength={6}
              value={otpCode}
              onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
              placeholder="6-digit OTP"
              className="w-full rounded-xl border border-amber-500/50 bg-slate-950 px-4 py-3 text-center font-mono text-xl tracking-widest outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOtpModal(null)}
                className="px-4 py-2 text-xs text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
              >
                Verify OTP
              </button>
            </div>
          </form>
        </div>
      )}

      {/* SESSION NOTES MODAL */}
      {notesBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveNotes}
            className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-lg font-bold">Publish Session Notes & Homework</h3>
            <textarea
              required
              rows={3}
              value={summaryText}
              onChange={(e) => setSummaryText(e.target.value)}
              placeholder="Topics covered today..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm outline-none"
            />
            <textarea
              rows={2}
              value={homeworkText}
              onChange={(e) => setHomeworkText(e.target.value)}
              placeholder="Homework assignments / practice exercises"
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNotesBookingId(null)}
                className="px-4 py-2 text-xs text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
              >
                Publish
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
