'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  KeyRound,
  MessageSquare,
  PlusCircle,
  Star,
  Video,
  Wallet,
  XCircle,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi } from '@/lib/api';

interface StudentBooking {
  id: string;
  bookingCode: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  mode: 'ONLINE' | 'IN_PERSON';
  status: string;
  escrowStatus: string;
  totalPaidMinor: number;
  currency: 'INR' | 'USD';
  addressLine?: string | null;
  subject: { name: string };
  teacher: { user: { name: string } };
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
  const { user, loadingUser, formatDisplayMoney, notify } = useApp();
  const [bookings, setBookings] = useState<StudentBooking[]>([]);
  const [wallet, setWallet] = useState<WalletState | null>(null);
  const [activeTab, setActiveTab] = useState<'bookings' | 'wallet'>('bookings');

  const [reviewBookingId, setReviewBookingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  const [chatBookingId, setChatBookingId] = useState<string | null>(null);
  const [messages, setMessages] = useState<
    Array<{ id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } }>
  >([]);
  const [chatInput, setChatInput] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [bRes, wRes] = await Promise.all([
        webApi.get<{ bookings: StudentBooking[] }>('/api/v1/bookings'),
        webApi.get<{ wallet: WalletState }>('/api/v1/wallet'),
      ]);
      setBookings(bRes.bookings);
      setWallet(wRes.wallet);
    } catch {
      // handled when unauthenticated
    }
  }, []);

  useEffect(() => {
    if (user) void loadData();
  }, [user, loadData]);

  const handleSandboxTopup = async () => {
    try {
      await webApi.post('/api/v1/wallet/sandbox-topup', { amountMinor: 100000 });
      notify('success', 'Added ₹1,000 sandbox test funds to your wallet.');
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Top-up failed.');
    }
  };

  const handleCancel = async (bookingId: string) => {
    const reason = window.prompt('Reason for cancellation (e.g., Schedule conflict):');
    if (!reason || reason.trim().length < 5) return;
    try {
      const res = await webApi.post<{ refund?: { tier: string } }>(
        `/api/v1/bookings/${bookingId}/cancel`,
        { reason },
      );
      notify(
        'success',
        `Booking cancelled (${res.refund?.tier ?? 'CANCELLED'}). Refund credited to wallet if eligible.`,
      );
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  const handleDispute = async (bookingId: string) => {
    const reason = window.prompt('Describe the issue for Admin Dispute Desk:');
    if (!reason || reason.trim().length < 10) return;
    try {
      await webApi.post(`/api/v1/bookings/${bookingId}/dispute`, { reason });
      notify('info', 'Dispute opened. Escrow is held safely until Admin resolves.');
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Could not open dispute.');
    }
  };

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewBookingId) return;
    try {
      await webApi.post(`/api/v1/bookings/${reviewBookingId}/review`, {
        rating,
        comment,
      });
      notify('success', 'Thank you! Verified review submitted.');
      setReviewBookingId(null);
      setComment('');
      void loadData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to submit review.');
    }
  };

  const openChat = async (bookingId: string) => {
    setChatBookingId(bookingId);
    try {
      const res = await webApi.get<{
        messages: Array<{ id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } }>;
      }>(`/api/v1/bookings/${bookingId}/messages`);
      setMessages(res.messages);
    } catch {
      setMessages([]);
    }
  };

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatBookingId || !chatInput.trim()) return;
    try {
      const res = await webApi.post<{
        message: { id: string; content: string; wasMasked: boolean; sender: { name: string; role: string } };
      }>(`/api/v1/bookings/${chatBookingId}/messages`, { content: chatInput.trim() });
      setMessages((prev) => [...prev, res.message]);
      setChatInput('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Message failed.');
    }
  };

  if (loadingUser) {
    return <div className="p-12 text-center text-sm text-slate-500">Loading Student Portal...</div>;
  }

  if (!user || user.role !== 'STUDENT') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <h1 className="text-2xl font-bold">Student Portal Access Required</h1>
        <p className="text-sm text-slate-500">Sign in with a Student account to view bookings, doorstep OTPs, and classroom links.</p>
        <Link href="/login" className="inline-block px-6 py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm">
          Sign In
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold">Student Learning Hub</h1>
          <p className="text-sm text-slate-500">Welcome back, {user.name}</p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleSandboxTopup}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 text-emerald-500 text-xs font-bold hover:bg-emerald-500/20"
          >
            <PlusCircle className="h-4 w-4" /> +₹1,000 Sandbox Top-Up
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
          <div className="text-xs font-semibold text-slate-500">Wallet Balance</div>
          <div className="text-2xl font-extrabold text-emerald-500 mt-1">
            {wallet ? formatDisplayMoney(wallet.availableMinor, wallet.currency) : '—'}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-semibold text-slate-500">Confirmed / Active Classes</div>
          <div className="text-2xl font-extrabold mt-1">
            {bookings.filter((b) => ['CONFIRMED', 'IN_PROGRESS'].includes(b.status)).length}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <div className="text-xs font-semibold text-slate-500">Completed Sessions</div>
          <div className="text-2xl font-extrabold mt-1">
            {bookings.filter((b) => b.status === 'COMPLETED').length}
          </div>
        </div>
      </div>

      {/* TABS */}
      <div className="flex gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('bookings')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 ${
            activeTab === 'bookings' ? 'bg-emerald-500 text-white' : 'text-slate-500'
          }`}
        >
          <Calendar className="h-4 w-4" /> My Bookings ({bookings.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('wallet')}
          className={`px-4 py-2 rounded-xl text-sm font-bold flex items-center gap-2 ${
            activeTab === 'wallet' ? 'bg-emerald-500 text-white' : 'text-slate-500'
          }`}
        >
          <Wallet className="h-4 w-4" /> Wallet & Ledger
        </button>
      </div>

      {activeTab === 'bookings' ? (
        <div className="space-y-4">
          {bookings.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-10 text-center text-slate-500">
              No bookings yet. Browse verified teachers to schedule your first 1-on-1 session!
            </div>
          ) : (
            bookings.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-emerald-500">
                        {b.bookingCode}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 dark:bg-slate-800">
                        {b.status}
                      </span>
                      <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-500">
                        {b.mode === 'IN_PERSON' ? 'Home Visit' : 'Online Live'}
                      </span>
                    </div>
                    <h3 className="text-lg font-bold mt-1">
                      {b.subject.name} with {b.teacher.user.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {new Date(b.startTime).toLocaleString()} • {b.durationMinutes} mins
                      {b.addressLine ? ` • ${b.addressLine}` : ''}
                    </p>
                  </div>

                  <div className="md:text-right">
                    <div className="text-lg font-extrabold">
                      {formatDisplayMoney(b.totalPaidMinor, b.currency)}
                    </div>
                    <div className="text-[11px] text-slate-400">{b.escrowStatus}</div>
                  </div>
                </div>

                {/* HOME TUITION DOORSTEP OTP CARDS */}
                {b.mode === 'IN_PERSON' && b.otps.length > 0 && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-amber-500/10 border border-amber-500/30 p-3.5">
                    {b.otps.map((otp) => (
                      <div key={otp.id} className="flex items-center justify-between">
                        <div>
                          <div className="text-[11px] font-bold uppercase text-amber-500 flex items-center gap-1">
                            <KeyRound className="h-3.5 w-3.5" /> {otp.otpType} OTP (Share with Teacher)
                          </div>
                          <div className="font-mono text-xl font-extrabold tracking-widest mt-0.5">
                            {otp.code ?? '••••••'}
                          </div>
                        </div>
                        <span className="text-xs font-semibold">
                          {otp.verifiedAt ? '✓ Verified' : 'Pending'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {b.sessionNote && (
                  <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3.5 text-xs space-y-1">
                    <div className="font-bold text-emerald-500 flex items-center gap-1">
                      <BookOpen className="h-3.5 w-3.5" /> Teacher Session Notes & Homework
                    </div>
                    <p>{b.sessionNote.summary}</p>
                    {b.sessionNote.homework && (
                      <p className="text-slate-400">
                        <strong>Homework:</strong> {b.sessionNote.homework}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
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
                    onClick={() => openChat(b.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold hover:border-emerald-500"
                  >
                    <MessageSquare className="h-3.5 w-3.5" /> Chat
                  </button>

                  {['PENDING_PAYMENT', 'CONFIRMED'].includes(b.status) && (
                    <button
                      type="button"
                      onClick={() => handleCancel(b.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-rose-500/40 text-rose-500 text-xs font-semibold hover:bg-rose-500/10"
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
                      onClick={() => handleDispute(b.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-700 text-xs text-slate-400 hover:text-amber-500"
                    >
                      <AlertTriangle className="h-3.5 w-3.5" /> Report Issue
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <h2 className="font-bold text-lg">Wallet Ledger</h2>
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {(wallet?.ledgerEntries ?? []).map((entry) => (
              <div key={entry.id} className="py-3 flex justify-between items-center text-sm">
                <div>
                  <div className="font-semibold">{entry.description}</div>
                  <div className="text-xs text-slate-500">
                    {entry.entryType} • {new Date(entry.createdAt).toLocaleString()}
                  </div>
                </div>
                <span
                  className={`font-mono font-bold ${
                    entry.direction === 'CREDIT' ? 'text-emerald-500' : 'text-rose-500'
                  }`}
                >
                  {entry.direction === 'CREDIT' ? '+' : '-'}
                  {formatDisplayMoney(entry.amountMinor, wallet?.currency ?? 'INR')}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* REVIEW MODAL */}
      {reviewBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitReview}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-800 p-6 space-y-4"
          >
            <h3 className="text-lg font-bold">Rate Your Session</h3>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setRating(n)}
                  className={`px-3 py-2 rounded-xl font-bold text-sm ${
                    rating >= n ? 'bg-amber-500 text-slate-950' : 'bg-slate-800 text-slate-400'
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
              placeholder="Share how the class went..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReviewBookingId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-5 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
              >
                Submit Review
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CHAT MODAL */}
      {chatBookingId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-800 p-6 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="font-bold">Session Chat</h3>
              <button
                type="button"
                onClick={() => setChatBookingId(null)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Close
              </button>
            </div>
            <div className="h-64 overflow-y-auto space-y-2 rounded-xl bg-slate-950 p-3 border border-slate-800">
              {messages.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-8">No messages yet.</p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="text-xs bg-slate-900 rounded-lg p-2.5">
                    <span className="font-bold text-emerald-400">{m.sender.name}: </span>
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
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs outline-none"
              />
              <button
                type="submit"
                className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
              >
                Send
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
