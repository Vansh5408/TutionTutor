'use client';

import React, { useEffect } from 'react';
import { CheckCircle2, GraduationCap, Printer, ShieldCheck, X } from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';

export interface ReceiptBookingData {
  id: string;
  bookingCode: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  mode: 'ONLINE' | 'IN_PERSON';
  sessionCount?: number;
  status: string;
  escrowStatus: string;
  hourlyRateMinor?: number;
  baseTuitionMinor?: number;
  packDiscountMinor?: number;
  promoDiscountMinor?: number;
  totalPaidMinor: number;
  platformCommissionMinor?: number;
  currency: 'INR' | 'USD';
  promoCode?: string | null;
  addressLine?: string | null;
  city?: string | null;
  createdAt?: string;
  subject: { name: string };
  teacher: { user: { name: string; email?: string } };
  student?: { user: { name: string; email?: string } };
}

export function BookingReceiptModal({
  booking,
  onClose,
}: {
  booking: ReceiptBookingData;
  onClose: () => void;
}) {
  const { user, formatDisplayMoney } = useApp();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const baseMinor = booking.baseTuitionMinor ?? booking.totalPaidMinor;
  const packMinor = booking.packDiscountMinor ?? 0;
  const promoMinor = booking.promoDiscountMinor ?? 0;
  const studentName = booking.student?.user?.name ?? user?.name ?? 'Student';
  const studentEmail = booking.student?.user?.email ?? user?.email ?? '';

  return (
    <div className="print-only-container fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className="print-receipt-card w-full max-w-2xl rounded-3xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-6 sm:p-8 space-y-6 my-8">
        {/* TOP ACTION BAR (HIDDEN WHEN PRINTING) */}
        <div className="no-print flex items-center justify-between gap-3 pb-4 border-b border-slate-200">
          <span className="text-xs font-bold uppercase tracking-wider text-emerald-600">
            Official Tuition Receipt
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-sm"
            >
              <Printer className="h-3.5 w-3.5" /> Print / Save PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close receipt"
              className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-slate-900 hover:bg-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* RECEIPT HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-2xl bg-emerald-500 text-white flex items-center justify-center shrink-0">
              <GraduationCap className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl font-extrabold tracking-tight text-slate-900">
                TutorPulse Technologies
              </h2>
              <p className="text-xs text-slate-500">
                Escrow-Protected Hourly Tuition Invoice
              </p>
            </div>
          </div>

          <div className="sm:text-right">
            <div className="font-mono text-sm font-extrabold text-emerald-600">
              {booking.bookingCode}
            </div>
            <div className="text-xs text-slate-500">
              Issued:{' '}
              {new Date(booking.createdAt ?? booking.startTime).toLocaleDateString()}
            </div>
            <div className="inline-flex items-center gap-1 mt-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[11px] font-bold">
              <CheckCircle2 className="h-3 w-3" /> {booking.status} • {booking.escrowStatus}
            </div>
          </div>
        </div>

        {/* PARTICIPANTS & SESSION DETAILS */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-2xl bg-slate-50 border border-slate-200 p-4 text-xs">
          <div className="space-y-1">
            <div className="font-bold uppercase tracking-wider text-slate-400 text-[10px]">
              Billed To (Student)
            </div>
            <div className="font-bold text-sm text-slate-900">{studentName}</div>
            {studentEmail && <div className="text-slate-600">{studentEmail}</div>}
            {booking.addressLine && (
              <div className="text-slate-600">
                {booking.addressLine}
                {booking.city ? `, ${booking.city}` : ''}
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="font-bold uppercase tracking-wider text-slate-400 text-[10px]">
              Tutor & Session
            </div>
            <div className="font-bold text-sm text-slate-900">
              {booking.teacher.user.name}
            </div>
            <div className="text-slate-700 font-medium">
              {booking.subject.name} •{' '}
              {booking.mode === 'IN_PERSON' ? 'In-Person Home Tuition' : 'Online Live Whiteboard'}
            </div>
            <div className="text-slate-600">
              {new Date(booking.startTime).toLocaleString()} ({booking.durationMinutes} mins
              {booking.sessionCount && booking.sessionCount > 1
                ? ` × ${booking.sessionCount} sessions`
                : ''}
              )
            </div>
          </div>
        </div>

        {/* LINE ITEMS */}
        <div className="rounded-2xl border border-slate-200 overflow-hidden">
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 uppercase">
              <tr>
                <th className="py-3 px-4">Description</th>
                <th className="py-3 px-4 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              <tr>
                <td className="py-3 px-4 font-medium text-slate-800">
                  {booking.subject.name} Tuition ({booking.durationMinutes}m
                  {booking.sessionCount && booking.sessionCount > 1
                    ? ` × ${booking.sessionCount} pack`
                    : ''}
                  )
                  {booking.hourlyRateMinor ? (
                    <span className="text-slate-500">
                      {' '}
                      @ {formatDisplayMoney(booking.hourlyRateMinor, booking.currency)}/hr
                    </span>
                  ) : null}
                </td>
                <td className="py-3 px-4 text-right font-mono font-semibold text-slate-900">
                  {formatDisplayMoney(baseMinor, booking.currency)}
                </td>
              </tr>

              {packMinor > 0 && (
                <tr>
                  <td className="py-3 px-4 text-emerald-700 font-medium">
                    Multi-Session Pack Discount
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                    -{formatDisplayMoney(packMinor, booking.currency)}
                  </td>
                </tr>
              )}

              {promoMinor > 0 && (
                <tr>
                  <td className="py-3 px-4 text-emerald-700 font-medium">
                    Promo Savings {booking.promoCode ? `(${booking.promoCode})` : ''}
                  </td>
                  <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-700">
                    -{formatDisplayMoney(promoMinor, booking.currency)}
                  </td>
                </tr>
              )}

              <tr className="bg-slate-50 font-extrabold text-sm">
                <td className="py-3.5 px-4 text-slate-900">
                  Total Paid ({booking.currency})
                </td>
                <td className="py-3.5 px-4 text-right font-mono text-emerald-600">
                  {formatDisplayMoney(booking.totalPaidMinor, booking.currency)}
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* FOOTER GUARANTEE */}
        <div className="flex items-center justify-between text-[11px] text-slate-500 pt-2 border-t border-slate-200">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Protected by TutorPulse Escrow Ledger & 12-Hour Refund Shield
          </span>
          <span className="font-mono">ID: {booking.id.slice(0, 12)}</span>
        </div>
      </div>
    </div>
  );
}
