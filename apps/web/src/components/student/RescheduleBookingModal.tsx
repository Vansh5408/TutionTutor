'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { Calendar, Clock, Loader2, X } from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { webApi } from '@/lib/api';

interface SlotItem {
  startTime: string;
  endTime: string;
  label: string;
}

export interface ReschedulableBooking {
  id: string;
  bookingCode: string;
  teacherId: string;
  startTime: string;
  durationMinutes: number;
  subject: { name: string };
  teacher: { user: { name: string } };
}

export function RescheduleBookingModal({
  booking,
  onClose,
  onRescheduled,
}: {
  booking: ReschedulableBooking;
  onClose: () => void;
  onRescheduled: () => void;
}) {
  const { notify } = useApp();

  const next14Days = useMemo(() => {
    return Array.from({ length: 14 }, (_, i) => {
      const d = new Date(Date.now() + (i + 1) * 24 * 60 * 60 * 1000);
      return {
        iso: d.toISOString().slice(0, 10),
        label: d.toLocaleDateString('en-US', {
          weekday: 'short',
          month: 'short',
          day: 'numeric',
        }),
      };
    });
  }, []);

  const [selectedDate, setSelectedDate] = useState<string>(next14Days[0]?.iso ?? '');
  const [slots, setSlots] = useState<SlotItem[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [selectedSlot, setSelectedSlot] = useState('');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    if (!booking.teacherId || !selectedDate) return;
    setLoadingSlots(true);
    setErrorMsg(null);
    webApi
      .get<{ slots: SlotItem[] }>(
        `/api/v1/teachers/${booking.teacherId}/slots?date=${selectedDate}&duration=${booking.durationMinutes}`,
      )
      .then((res) => {
        setSlots(res.slots ?? []);
        setSelectedSlot(res.slots?.[0]?.startTime ?? '');
      })
      .catch((err) => {
        setSlots([]);
        setSelectedSlot('');
        setErrorMsg(err instanceof Error ? err.message : 'Unable to fetch open slots.');
      })
      .finally(() => setLoadingSlots(false));
  }, [booking.teacherId, booking.durationMinutes, selectedDate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSlot) {
      setErrorMsg('Please select an available time slot.');
      return;
    }
    const trimmedReason = reason.trim();
    if (trimmedReason.length > 0 && trimmedReason.length < 3) {
      setErrorMsg('Reason must be at least 3 characters (or leave blank).');
      return;
    }
    setSubmitting(true);
    setErrorMsg(null);
    try {
      await webApi.post(`/api/v1/bookings/${booking.id}/reschedule`, {
        startTime: selectedSlot,
        ...(trimmedReason.length >= 3 ? { reason: trimmedReason } : {}),
      });
      notify('success', `Booking ${booking.bookingCode} rescheduled successfully!`);
      onRescheduled();
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not reschedule booking.';
      setErrorMsg(msg);
      notify('error', msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="font-mono text-xs font-bold text-emerald-500">
              {booking.bookingCode}
            </span>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Reschedule Session
            </h3>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {booking.subject.name} with {booking.teacher.user.name} ({booking.durationMinutes} mins)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
          <Clock className="h-3.5 w-3.5 text-amber-500 shrink-0" />
          <span>
            Current slot: <strong>{new Date(booking.startTime).toLocaleString()}</strong>
          </span>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400 flex items-center gap-1">
            <Calendar className="h-3.5 w-3.5" /> Pick New Date
          </label>
          <select
            value={selectedDate}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2.5 text-sm text-slate-900 dark:text-white outline-none"
          >
            {next14Days.map((d) => (
              <option key={d.iso} value={d.iso}>
                {d.label}
              </option>
            ))}
          </select>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Available Time Slots
          </label>
          {loadingSlots ? (
            <div className="py-5 flex items-center justify-center gap-2 text-xs text-slate-500">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-500" /> Checking teacher calendar...
            </div>
          ) : slots.length === 0 ? (
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              No open {booking.durationMinutes}-minute slots on this date. Try another day.
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 max-h-44 overflow-y-auto">
              {slots.map((slot) => (
                <button
                  key={slot.startTime}
                  type="button"
                  onClick={() => setSelectedSlot(slot.startTime)}
                  className={`py-2 px-2 rounded-xl text-xs font-semibold border transition-all ${
                    selectedSlot === slot.startTime
                      ? 'bg-emerald-500 text-white border-emerald-500 shadow-sm'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
                  }`}
                >
                  {slot.label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-semibold text-slate-600 dark:text-slate-400">
            Reason (optional)
          </label>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={240}
            placeholder="e.g., School exam timing changed"
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3.5 py-2.5 text-xs text-slate-900 dark:text-white outline-none"
          />
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting || !selectedSlot}
            className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Confirm New Slot
          </button>
        </div>
      </form>
    </div>
  );
}
