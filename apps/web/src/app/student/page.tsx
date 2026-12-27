'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CalendarClock,
  CreditCard,
  Heart,
  KeyRound,
  Loader2,
  MessageSquare,
  PlusCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
  Star,
  Video,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi } from '@/lib/api';
import { getSwrCache, isAbortError, swrGet } from '@/lib/swr';
import { TeacherCard } from '@/components/teachers/TeacherCard';
import type { ReceiptBookingData } from '@/components/student/BookingReceiptModal';

const SecuritySettingsPanel = dynamic(
  () =>
    import('@/components/security/SecuritySettingsPanel').then(
      (m) => m.SecuritySettingsPanel,
    ),
  {
    loading: () => (
      <div className="h-64 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    ),
  },
);

const BookingReceiptModal = dynamic(() =>
  import('@/components/student/BookingReceiptModal').then(
    (m) => m.BookingReceiptModal,
  ),
);

const RescheduleBookingModal = dynamic(() =>
  import('@/components/student/RescheduleBookingModal').then(
    (m) => m.RescheduleBookingModal,
  ),
);

interface StudentBooking extends ReceiptBookingData {
  teacherId: string;
  otps: Array<{
    id: string;
    otpType: 'START' | 'END';
    code: string | null;
    verifiedAt: string | null;
  }>;
  sessionNote?: { summary: string; homework?: string | null } | null;
  review?: { rating: number; comment: string } | null;
  dispute?: { status: string; reason: string } | null;
}

interface WalletState {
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
}

export default function StudentPortalPage() {
  const {
    user,
    loadingUser,
    formatDisplayMoney,
    notify,
    favoriteTeachers,
    loadingFavorites,
    refreshFavorites,
  } = useApp();

  const [bookings, setBookings] = useState<StudentBooking[]>([]);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'bookings' | 'saved' | 'wallet' | 'security'>('bookings');
  const [bookingFilter, setBookingFilter] = useState<'ALL' | 'ACTIVE' | 'COMPLETED' | 'OTHER'>('ALL');
  const [toppingUp, setToppingUp] = useState(false);
  const [payingBookingId, setPayingBookingId] = useState<string | null>(null);

  // Modals
  const [rescheduleBooking, setRescheduleBooking] = useState<StudentBooking | null>(null);
  const [receiptBooking, setReceiptBooking] = useState<StudentBooking | null>(null);

  const [cancelBookingId, setCancelBookingId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const [disputeBookingId, setDisputeBookingId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState('');
  const [openingDispute, setOpeningDispute] = useState(false);

  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);

  const [chatBookingId, setChatBookingId] = useState<string | null>(null);
  const [loadingChat, setLoadingChat] = useState(false);
  const [sendingChat, setSendingChat] = useState(false);
  const [messages, setMessages] = useState<
    Array<{ id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } }>
  >([]);
  const [chatInput, setChatInput] = useState('');

  const loadData = useCallback(async (force = false, signal?: AbortSignal) => {
    const cachedBookings = getSwrCache<{ bookings: StudentBooking[] }>('/api/v1/bookings');
    const cachedWallet = getSwrCache<{ wallet: WalletState }>('/api/v1/wallet');
    if (cachedBookings && cachedWallet) {
      setBookings(cachedBookings.data.bookings ?? []);
      setWallet(cachedWallet.data.wallet ?? null);
      setLoadingData(false);
    } else {
      setLoadingData(true);
    }
    setLoadError(null);
    try {
      const [bRes, wRes] = await Promise.all([
        swrGet<{ bookings: StudentBooking[] }>('/api/v1/bookings', {
          dedupIntervalMs: force ? 0 : 12000,
          force,
          signal,
        }),
        swrGet<{ wallet: WalletState }>('/api/v1/wallet', {
          dedupIntervalMs: force ? 0 : 12000,
          force,
          signal,
        }),
      ]);
      if (signal?.aborted) return;
      setBookings(bRes.bookings ?? []);
      setWallet(wRes.wallet ?? null);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load bookings and wallet data.',
      );
    } finally {
      if (!signal?.aborted) setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'STUDENT') {
      const controller = new AbortController();
      void loadData(false, controller.signal);
      return () => controller.abort();
    } else if (!loadingUser) {
      setLoadingData(false);
    }
  }, [user?.id, user?.role, loadingUser, loadData]);

  const filteredBookings = useMemo(() => {
    if (bookingFilter === 'ALL') return bookings;
    if (bookingFilter === 'ACTIVE') {
      return bookings.filter((b) =>
        ['PENDING_PAYMENT', 'CONFIRMED', 'IN_PROGRESS'].includes(b.status),
      );
    }
    if (bookingFilter === 'COMPLETED') {
      return bookings.filter((b) => b.status === 'COMPLETED');
    }
    return bookings.filter((b) =>
      ['CANCELLED', 'REFUNDED', 'DISPUTED'].includes(b.status),
    );
  }, [bookings, bookingFilter]);

  const handleSandboxTopup = async () => {
    setToppingUp(true);
    try {
      await webApi.post('/api/v1/wallet/sandbox-topup', { amountMinor: 100000 });
      notify('success', 'Added ₹1,000 sandbox test funds to your wallet.');
      await loadData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Top-up failed.');
    } finally {
      setToppingUp(false);
    }
  };

  const handlePayPendingBooking = async (bookingId: string) => {
    setPayingBookingId(bookingId);
    try {
      await webApi.post(
        `/api/v1/bookings/${bookingId}/checkout`,
        {
          provider: 'SANDBOX',
          paymentMethod: 'UPI',
          useWalletBalance: true,
          sandboxOutcome: 'SUCCEED',
        },
        { idempotent: true },
      );
      notify('success', 'Payment completed & held in Escrow!');
      await loadData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Checkout failed.');
    } finally {
      setPayingBookingId(null);
    }
  };

  const submitCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelBookingId || cancelReason.trim().length < 5) return;
    setCancelling(true);
    try {
      const res = await webApi.post<{ refund?: { tier: string } }>(
        `/api/v1/bookings/${cancelBookingId}/cancel`,
        { reason: cancelReason.trim() },
      );
      notify(
        'success',
        `Booking cancelled (${res.refund?.tier ?? 'CANCELLED'}). Refund credited to wallet if eligible.`,
      );
      setCancelBookingId(null);
      setCancelReason('');
      await loadData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cancellation failed.');
    } finally {
      setCancelling(false);
    }
  };

  const submitDispute = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disputeBookingId || disputeReason.trim().length < 10) return;
    setOpeningDispute(true);
    try {
      await webApi.post(`/api/v1/bookings/${disputeBookingId}/dispute`, {
        reason: disputeReason.trim(),
      });
      notify('info', 'Dispute opened. Escrow is held safely until Admin resolves.');
      setDisputeBookingId(null);
      setDisputeReason('');
      await loadData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not open dispute.');
    } finally {
      setOpeningDispute(false);
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    setSubmittingReview(true);
    try {
      await webApi.post(`/api/v1/bookings/${reviewBookingId}/review`, {
        rating,
        comment: comment.trim(),
      });
      notify('success', 'Thank you! Verified review submitted.');
      setReviewBookingId(null);
      setComment('');
      await loadData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit review.');
    } finally {
      setSubmittingReview(false);
    }
  };

  const openChat = async (bookingId: string) => {
    setChatBookingId(bookingId);
    setLoadingChat(true);
    try {
      const res = await webApi.get<{
        messages: Array<{ id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } }>;
      }>(`/api/v1/bookings/${bookingId}/messages`);
      setMessages(res.messages ?? []);
    } catch {
      setMessages([]);
    } finally {
      setLoadingChat(false);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatBookingId || !chatInput.trim()) return;
    setSendingChat(true);
    try {
      const res = await webApi.post<{
        message: { id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } };
      }>(`/api/v1/bookings/${chatBookingId}/messages`, { content: chatInput.trim() });
      setMessages((prev) => [...prev, res.message]);
      setChatInput('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Message failed.');
    } finally {
      setSendingChat(false);
    }
  };

  if (loadingUser) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8 animate-pulse">
        <div className="h-10 w-64 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    );
  }

  if (!user || user.role !== 'STUDENT') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Student Portal Access Required
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Sign in with a Student account to view bookings, saved tutors, doorstep OTPs, and classroom links.
        </p>
        <Link
          href="/login"
          className="inline-block px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm"
        >
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <>
      <div
        className={`mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8 ${
          receiptBooking ? 'no-print' : ''
        }`}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              Student Learning Hub
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Welcome back, {user.name}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              disabled={toppingUp}
              onClick={() => void handleSandboxTopup()}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 text-xs font-bold hover:bg-emerald-500/20 disabled:opacity-50"
            >
              {toppingUp ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PlusCircle className="h-4 w-4" />
              )}
              +₹1,000 Sandbox Top-Up
            </button>
            <Link
              href="/teachers"
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
            >
              Book New Session
            </Link>
          </div>
        </div>

        {/* KPI ROW */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Wallet Balance
            </div>
            <div className="text-2xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
              {wallet ? formatDisplayMoney(wallet.availableMinor, wallet.currency) : '—'}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Confirmed / Active Classes
            </div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {bookings.filter((b) => ['CONFIRMED', 'IN_PROGRESS'].includes(b.status)).length}
            </div>
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
              Completed Sessions
            </div>
            <div className="text-2xl font-extrabold text-slate-900 dark:text-white mt-1">
              {bookings.filter((b) => b.status === 'COMPLETED').length}
            </div>
          </div>
        </div>

        {loadError && (
          <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
            <span>{loadError}</span>
            <button
              type="button"
              onClick={() => void loadData(true)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry
            </button>
          </div>
        )}

        {/* TABS */}
        <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          {[
            { id: 'bookings' as const, label: `My Bookings (${bookings.length})`, icon: Calendar },
            { id: 'saved' as const, label: `Saved Tutors (${favoriteTeachers.length})`, icon: Heart },
            { id: 'wallet' as const, label: 'Wallet & Ledger', icon: Wallet },
            { id: 'security' as const, label: 'Security & 2FA', icon: ShieldCheck },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 transition-colors ${
                activeTab === item.id
                  ? 'bg-emerald-500 text-white'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <item.icon className="h-4 w-4" /> {item.label}
            </button>
          ))}
        </div>

        {activeTab === 'bookings' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'ALL', label: 'All' },
                    { id: 'ACTIVE', label: 'Upcoming & Active' },
                    { id: 'COMPLETED', label: 'Completed' },
                    { id: 'OTHER', label: 'Cancelled / Disputed' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setBookingFilter(f.id)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold ${
                      bookingFilter === f.id
                        ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => void loadData(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingData ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            {loadingData ? (
              <div className="space-y-3">
                {[1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-36 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                  />
                ))}
              </div>
            ) : filteredBookings.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  {bookings.length === 0
                    ? 'No bookings yet. Browse verified teachers to schedule your first 1-on-1 session!'
                    : 'No bookings match this filter.'}
                </p>
                {bookings.length === 0 && (
                  <Link
                    href="/teachers"
                    className="inline-block px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                  >
                    Find Tutors
                  </Link>
                )}
              </div>
            ) : (
              filteredBookings.map((b) => (
                <div
                  key={b.id}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          {b.bookingCode}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200">
                          {b.status}
                        </span>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-400">
                          {b.mode === 'IN_PERSON' ? 'Home Visit' : 'Online Live'}
                        </span>
                      </div>
                      <h3 className="text-lg font-bold text-slate-900 dark:text-white mt-1">
                        {b.subject.name} with {b.teacher.user.name}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {new Date(b.startTime).toLocaleString()} • {b.durationMinutes} mins
                        {b.addressLine ? ` • ${b.addressLine}` : ''}
                      </p>
                    </div>

                    <div className="md:text-right">
                      <div className="text-lg font-extrabold text-slate-900 dark:text-white">
                        {formatDisplayMoney(b.totalPaidMinor, b.currency)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {b.escrowStatus}
                      </div>
                    </div>
                  </div>

                  {/* HOME TUITION DOORSTEP OTP CARDS */}
                  {b.mode === 'IN_PERSON' && b.otps.length > 0 && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5">
                      {b.otps.map((otp) => (
                        <div key={otp.id} className="flex items-center justify-between">
                          <div>
                            <div className="text-[11px] font-bold uppercase text-amber-700 dark:text-amber-400 flex items-center gap-1">
                              <KeyRound className="h-3.5 w-3.5" /> {otp.otpType} OTP (Share with Teacher)
                            </div>
                            <div className="font-mono text-xl font-extrabold tracking-widest text-slate-900 dark:text-white mt-0.5">
                              {otp.code ?? '••••••'}
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {otp.verifiedAt ? '✓ Verified' : 'Pending'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  {b.sessionNote && (
                    <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-xs space-y-1 text-slate-800 dark:text-slate-200">
                      <div className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                        <BookOpen className="h-3.5 w-3.5" /> Teacher Session Notes & Homework
                      </div>
                      <p>{b.sessionNote.summary}</p>
                      {b.sessionNote.homework && (
                        <p className="text-slate-600 dark:text-slate-300">
                          <strong>Homework:</strong> {b.sessionNote.homework}
                        </p>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-1">
                    {b.status === 'PENDING_PAYMENT' && (
                      <button
                        type="button"
                        disabled={payingBookingId === b.id}
                        onClick={() => void handlePayPendingBooking(b.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50"
                      >
                        {payingBookingId === b.id ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CreditCard className="h-3.5 w-3.5" />
                        )}
                        Complete Checkout
                      </button>
                    )}

                    {b.mode === 'ONLINE' && ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
                      <Link
                        href={`/classroom/${b.id}`}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
                      >
                        <Video className="h-3.5 w-3.5" /> Join Live Whiteboard Classroom
                      </Link>
                    )}

                    <button
                      type="button"
                      onClick={() => void openChat(b.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                    >
                      <MessageSquare className="h-3.5 w-3.5" /> Chat
                    </button>

                    {['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status) && (
                      <button
                        type="button"
                        onClick={() => setRescheduleBooking(b)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-semibold hover:bg-sky-500/20"
                      >
                        <CalendarClock className="h-3.5 w-3.5" /> Reschedule
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setReceiptBooking(b)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-emerald-500"
                    >
                      <Printer className="h-3.5 w-3.5" /> Receipt
                    </button>

                    {['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status) && (
                      <button
                        type="button"
                        onClick={() => {
                          setCancelBookingId(b.id);
                          setCancelReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-semibold hover:bg-rose-500/10"
                      >
                        <XCircle className="h-3.5 w-3.5" /> Cancel Booking
                      </button>
                    )}

                    {b.status === 'COMPLETED' && !b.review && (
                      <button
                        type="button"
                        onClick={() => setReviewBookingId(b.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold"
                      >
                        <Star className="h-3.5 w-3.5" /> Rate Teacher
                      </button>
                    )}

                    {['CONFIRMED', 'IN_PROGRESS', 'COMPLETED'].includes(b.status) && !b.dispute && (
                      <button
                        type="button"
                        onClick={() => {
                          setDisputeBookingId(b.id);
                          setDisputeReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-amber-400"
                      >
                        <AlertTriangle className="h-3.5 w-3.5" /> Report Issue
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {activeTab === 'saved' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Your bookmarked verified teachers for quick hourly booking.
              </p>
              <button
                type="button"
                onClick={() => void refreshFavorites()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-emerald-500"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loadingFavorites ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            {loadingFavorites ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-60 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                  />
                ))}
              </div>
            ) : favoriteTeachers.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-12 text-center space-y-3">
                <Heart className="h-8 w-8 text-slate-400 mx-auto" />
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  You haven&apos;t saved any tutors yet. Tap the heart icon on any teacher card to bookmark them here.
                </p>
                <Link
                  href="/teachers"
                  className="inline-block px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  Explore Verified Teachers
                </Link>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {favoriteTeachers.map((teacher) => (
                  <TeacherCard key={teacher.id} teacher={teacher} />
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'wallet' && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-bold text-lg text-slate-900 dark:text-white">Wallet Ledger</h2>
            {(wallet?.ledgerEntries ?? []).length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-400 py-6 text-center">
                No wallet transactions recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {(wallet?.ledgerEntries ?? []).map((entry) => (
                  <div key={entry.id} className="py-3 flex justify-between items-center text-sm">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {entry.description}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400">
                        {entry.entryType} • {new Date(entry.createdAt).toLocaleString()}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold ${
                        entry.direction === 'CREDIT'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {entry.direction === 'CREDIT' ? '+' : '-'}
                      {formatDisplayMoney(entry.amountMinor, wallet?.currency ?? 'INR')}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'security' && <SecuritySettingsPanel />}
      </div>

      {/* RESCHEDULE MODAL */}
      {rescheduleBooking && (
        <RescheduleBookingModal
          booking={rescheduleBooking}
          onClose={() => setRescheduleBooking(null)}
          onRescheduled={() => void loadData(true)}
        />
      )}

      {/* PRINTABLE RECEIPT MODAL */}
      {receiptBooking && (
        <BookingReceiptModal
          booking={receiptBooking}
          onClose={() => setReceiptBooking(null)}
        />
      )}

      {/* CANCEL BOOKING MODAL */}
      {cancelBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitCancel}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Cancel Booking
              </h3>
              <button
                type="button"
                onClick={() => setCancelBookingId(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Cancellations 12+ hours before start receive a 100% refund to your wallet; 2–12 hours receive a 50% refund.
            </p>
            <textarea
              required
              minLength={5}
              rows={3}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Reason for cancellation (min 5 characters)..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelBookingId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                Keep Booking
              </button>
              <button
                type="submit"
                disabled={cancelling || cancelReason.trim().length < 5}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {cancelling && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Confirm Cancellation
              </button>
            </div>
          </form>
        </div>
      )}

      {/* OPEN DISPUTE MODAL */}
      {disputeBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitDispute}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Open Admin Dispute
              </h3>
              <button
                type="button"
                onClick={() => setDisputeBookingId(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Describe what went wrong (min 10 characters). Escrow stays protected until resolved by an Admin.
            </p>
            <textarea
              required
              minLength={10}
              rows={3}
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value)}
              placeholder="Explain the issue clearly..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setDisputeBookingId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={openingDispute || disputeReason.trim().length < 10}
                className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5"
              >
                {openingDispute && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Submit Dispute
              </button>
            </div>
          </form>
        </div>
      )}

      {/* REVIEW MODAL */}
      {reviewBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitReview}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl"
          >
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Rate Your Session
            </h3>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className={`px-3 py-2 rounded-xl font-bold text-sm ${
                    rating >= n
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {n}★
                </button>
              ))}
            </div>
            <textarea
              required
              minLength={10}
              rows={3}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Share how the class went (min 10 characters)..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewBookingId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingReview}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {submittingReview && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Submit Review
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CHAT MODAL */}
      {chatBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center">
              <h3 className="font-bold text-slate-900 dark:text-white">Session Chat</h3>
              <button
                type="button"
                onClick={() => setChatBookingId(null)}
                className="text-xs font-semibold text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="h-64 overflow-y-auto space-y-2 rounded-xl bg-slate-50 dark:bg-slate-950 p-3 border border-slate-200 dark:border-slate-800">
              {loadingChat ? (
                <div className="py-12 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> Loading messages...
                </div>
              ) : messages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No messages yet.</p>
              ) : (
                messages.map((m) => (
                  <div
                    key={m.id}
                    className="text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-2.5 text-slate-800 dark:text-slate-100"
                  >
                    <span className="font-bold text-emerald-600 dark:text-emerald-400">
                      {m.sender.name}:{' '}
                    </span>
                    <span>{m.content}</span>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendMessage} className="flex gap-2">
              <input
                value={chatInput}
                onChange={(e) => setChatInput(e.target.value)}
                placeholder="Write a message..."
                className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
              />
              <button
                type="submit"
                disabled={sendingChat}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                {sendingChat && <Loader2 className="h-3 w-3 animate-spin" />}
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
