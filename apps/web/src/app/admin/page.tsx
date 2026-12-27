'use client';

import React, { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  BadgeCheck,
  DollarSign,
  FileText,
  Gavel,
  Lock,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { API_BASE_URL, webApi } from '@/lib/api';

type AdminTab =
  | 'overview'
  | 'kyc'
  | 'users'
  | 'bookings'
  | 'payouts'
  | 'disputes'
  | 'settings'
  | 'audit';

export default function AdminPortalPage() {
  const { user, loadingUser, formatDisplayMoney, notify } = useApp();
  const [tab, setTab] = useState<AdminTab>('overview');

  const [overview, setOverview] = useState<{
    kpis: {
      totalStudents: number;
      totalTeachers: number;
      pendingKycCount: number;
      activeBookingsCount: number;
      openDisputesCount: number;
      pendingPayoutsCount: number;
      grossVolumeMinor: number;
      platformRevenueMinor: number;
      paidBookingsCount: number;
    };
  } | null>(null);

  const [kycTeachers, setKycTeachers] = useState<
    Array<{
      id: string;
      headline: string;
      city: string;
      hourlyRateMinor: number;
      kycStatus: string;
      user: { name: string; email: string };
      documents: Array<{ id: string; originalFilename: string; docType: string }>;
    }>
  >([]);

  const [usersList, setUsersList] = useState<
    Array<{
      id: string;
      name: string;
      email: string;
      role: 'STUDENT' | 'TEACHER' | 'ADMIN';
      status: 'ACTIVE' | 'SUSPENDED' | 'BANNED';
      createdAt: string;
    }>
  >([]);

  const [bookingsList, setBookingsList] = useState<
    Array<{
      id: string;
      bookingCode: string;
      status: string;
      escrowStatus: string;
      totalPaidMinor: number;
      currency: 'INR' | 'USD';
      student: { user: { name: string } };
      teacher: { user: { name: string } };
      subject: { name: string };
    }>
  >([]);

  const [payoutsList, setPayoutsList] = useState<
    Array<{
      id: string;
      amountMinor: number;
      currency: 'INR' | 'USD';
      destinationType: string;
      destinationAccount: string;
      status: string;
      teacher: { user: { name: string; email: string } };
    }>
  >([]);

  const [disputesList, setDisputesList] = useState<
    Array<{
      id: string;
      reason: string;
      status: string;
      openedBy: { name: string; role: string };
      booking: {
        bookingCode: string;
        totalPaidMinor: number;
        currency: 'INR' | 'USD';
        student: { user: { name: string } };
        teacher: { user: { name: string } };
      };
    }>
  >([]);

  const [auditLogs, setAuditLogs] = useState<
    Array<{
      id: string;
      actorRole: string;
      action: string;
      targetType: string;
      targetId: string;
      ipAddress?: string | null;
      createdAt: string;
      actor?: { email: string } | null;
    }>
  >([]);

  const [commissionPct, setCommissionPct] = useState(15);
  const [fullRefundHours, setFullRefundHours] = useState(12);
  const [partialMinHours, setPartialMinHours] = useState(2);
  const [partialFeePct, setPartialFeePct] = useState(50);

  const [promoCode, setPromoCode] = useState('');
  const [promoPct, setPromoPct] = useState(15);
  const [subjectName, setSubjectName] = useState('');
  const [subjectCat, setSubjectCat] = useState('STEM');

  const loadAdminData = useCallback(async () => {
    try {
      const [ov, kyc, usr, bks, pay, disp, cfg, logs] = await Promise.all([
        webApi.get<typeof overview>('/api/v1/admin/overview'),
        webApi.get<{ teachers: typeof kycTeachers }>('/api/v1/admin/kyc'),
        webApi.get<{ users: typeof usersList }>('/api/v1/admin/users'),
        webApi.get<{ bookings: typeof bookingsList }>('/api/v1/admin/bookings'),
        webApi.get<{ payouts: typeof payoutsList }>('/api/v1/admin/payouts'),
        webApi.get<{ disputes: typeof disputesList }>('/api/v1/admin/disputes'),
        webApi.get<{
          settings: {
            platformCommissionBps: number;
            fullRefundHours: number;
            partialRefundMinHours: number;
            partialRefundFeeBps: number;
          };
        }>('/api/v1/admin/settings'),
        webApi.get<{ logs: typeof auditLogs }>('/api/v1/admin/audit-logs'),
      ]);

      setOverview(ov);
      setKycTeachers(kyc.teachers);
      setUsersList(usr.users);
      setBookingsList(bks.bookings);
      setPayoutsList(pay.payouts);
      setDisputesList(disp.disputes);
      setAuditLogs(logs.logs);
      setCommissionPct(cfg.settings.platformCommissionBps / 100);
      setFullRefundHours(cfg.settings.fullRefundHours);
      setPartialMinHours(cfg.settings.partialRefundMinHours);
      setPartialFeePct(cfg.settings.partialRefundFeeBps / 100);
    } catch {
      // handled when not admin
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') void loadAdminData();
  }, [user, loadAdminData]);

  const handleKycDecision = async (teacherId: string, status: 'APPROVED' | 'REJECTED') => {
    const notes =
      status === 'REJECTED'
        ? window.prompt('Reason for rejecting KYC:') ?? 'Incomplete credentials'
        : 'Verified by Admin Command';
    try {
      await webApi.patch(`/api/v1/admin/kyc/${teacherId}`, {
        status,
        notes,
        isFeatured: status === 'APPROVED',
      });
      notify('success', `Teacher KYC marked ${status}.`);
      void loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleUserStatus = async (userId: string, status: 'ACTIVE' | 'SUSPENDED' | 'BANNED') => {
    try {
      await webApi.patch(`/api/v1/admin/users/${userId}`, {
        status,
        reason: `Admin status change to ${status}`,
      });
      notify('success', `User updated to ${status}.`);
      void loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleBookingOverride = async (
    bookingId: string,
    action: 'RELEASE_ESCROW' | 'REFUND_STUDENT',
  ) => {
    try {
      await webApi.post(`/api/v1/admin/bookings/${bookingId}/override`, {
        action,
        reason: `Admin override: ${action}`,
      });
      notify('success', `Booking action ${action} executed.`);
      void loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Override failed.');
    }
  };

  const handlePayoutDecision = async (payoutId: string, status: 'PAID' | 'REJECTED') => {
    try {
      await webApi.patch(`/api/v1/admin/payouts/${payoutId}`, {
        status,
        referenceId: status === 'PAID' ? `UTR-${Date.now()}` : undefined,
        notes: status === 'REJECTED' ? 'Bank/UPI details mismatch' : 'Settled by Admin',
      });
      notify('success', `Payout marked ${status}.`);
      void loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payout update failed.');
    }
  };

  const handleDisputeResolve = async (
    disputeId: string,
    resolution: 'RESOLVED_REFUND' | 'RESOLVED_RELEASE' | 'RESOLVED_SPLIT',
  ) => {
    try {
      await webApi.post(`/api/v1/admin/disputes/${disputeId}/resolve`, {
        resolution,
        resolutionNotes: `Settled by Super Admin via ${resolution}`,
      });
      notify('success', `Dispute resolved: ${resolution}`);
      void loadAdminData();
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to resolve dispute.');
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await webApi.put('/api/v1/admin/settings', {
        platformCommissionBps: Math.round(commissionPct * 100),
        fullRefundHours,
        partialRefundMinHours: partialMinHours,
        partialRefundFeeBps: Math.round(partialFeePct * 100),
      });
      notify('success', 'Platform commission & cancellation rules updated!');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    }
  };

  const handleAddPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await webApi.post('/api/v1/admin/promos', {
        code: promoCode.toUpperCase(),
        discountType: 'PERCENT',
        value: promoPct,
        maxDiscountMinor: 50000,
        minOrderMinor: 20000,
      });
      notify('success', `Promo ${promoCode.toUpperCase()} created!`);
      setPromoCode('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Promo failed.');
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const slug = subjectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    try {
      await webApi.post('/api/v1/admin/subjects', {
        name: subjectName,
        category: subjectCat,
        slug,
      });
      notify('success', `Subject "${subjectName}" added!`);
      setSubjectName('');
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Subject creation failed.');
    }
  };

  if (loadingUser) {
    return <div className="p-12 text-center text-sm text-slate-500">Loading Admin Command Center...</div>;
  }

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <ShieldCheck className="h-12 w-12 text-amber-500 mx-auto" />
        <h1 className="text-2xl font-bold">Administrative Access Only</h1>
        <p className="text-sm text-slate-500">
          This command center enforces strict RBAC (`ADMIN` role required). Sign in as Super Admin to manage KYC, users, escrow, payouts, disputes, and audit logs.
        </p>
        <Link href="/login" className="inline-block px-6 py-3 rounded-xl bg-emerald-500 text-white font-bold text-sm">
          Sign In as Admin
        </Link>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'kyc', label: `KYC (${overview?.kpis.pendingKycCount ?? 0})`, icon: BadgeCheck },
    { id: 'users', label: 'Users & RBAC', icon: Users },
    { id: 'bookings', label: 'Bookings & Escrow', icon: FileText },
    { id: 'payouts', label: `Payouts (${overview?.kpis.pendingPayoutsCount ?? 0})`, icon: DollarSign },
    { id: 'disputes', label: `Disputes (${overview?.kpis.openDisputesCount ?? 0})`, icon: Gavel },
    { id: 'settings', label: 'Policy & CMS', icon: Settings },
    { id: 'audit', label: 'Audit Logs', icon: Lock },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-amber-500">
            Complete System Access • Audited Session
          </span>
          <h1 className="text-3xl font-extrabold">Admin Command Center</h1>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 ${
                tab === t.id
                  ? 'bg-emerald-500 text-white'
                  : 'border border-slate-200 dark:border-slate-800 text-slate-400 hover:text-white'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* OVERVIEW */}
      {tab === 'overview' && overview && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[
            { label: 'Gross Tuition Volume', val: formatDisplayMoney(overview.kpis.grossVolumeMinor, 'INR'), accent: 'text-emerald-500' },
            { label: 'Platform Commission Revenue', val: formatDisplayMoney(overview.kpis.platformRevenueMinor, 'INR'), accent: 'text-amber-400' },
            { label: 'Total Students / Teachers', val: `${overview.kpis.totalStudents} / ${overview.kpis.totalTeachers}`, accent: 'text-white' },
            { label: 'Active / Paid Bookings', val: `${overview.kpis.activeBookingsCount} / ${overview.kpis.paidBookingsCount}`, accent: 'text-sky-400' },
          ].map((k) => (
            <div key={k.label} className="rounded-2xl border border-slate-800 bg-slate-900 p-5">
              <div className="text-xs text-slate-400">{k.label}</div>
              <div className={`text-2xl font-extrabold mt-1 ${k.accent}`}>{k.val}</div>
            </div>
          ))}
        </div>
      )}

      {/* KYC QUEUE */}
      {tab === 'kyc' && (
        <div className="space-y-4">
          {kycTeachers.map((t) => (
            <div key={t.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-5 flex flex-col md:flex-row justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-lg">{t.user.name}</span>
                  <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 font-bold">
                    {t.kycStatus}
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  {t.user.email} • {t.city} • {formatDisplayMoney(t.hourlyRateMinor, 'INR')}/hr
                </p>
                <p className="text-sm text-slate-300">{t.headline}</p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {t.documents.map((d) => (
                    <a
                      key={d.id}
                      href={`${API_BASE_URL}/api/v1/admin/documents/${d.id}`}
                      className="text-xs px-2.5 py-1 rounded-lg bg-slate-800 text-emerald-400 hover:underline"
                    >
                      View {d.originalFilename}
                    </a>
                  ))}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleKycDecision(t.id, 'APPROVED')}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold"
                >
                  Approve & Feature
                </button>
                <button
                  type="button"
                  onClick={() => handleKycDecision(t.id, 'REJECTED')}
                  className="px-4 py-2 rounded-xl border border-rose-500/50 text-rose-400 text-xs font-bold"
                >
                  Reject
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* USERS & RBAC */}
      {tab === 'users' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 uppercase">
              <tr>
                <th className="p-4">Name / Email</th>
                <th className="p-4">Role</th>
                <th className="p-4">Status</th>
                <th className="p-4">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {usersList.map((u) => (
                <tr key={u.id}>
                  <td className="p-4">
                    <div className="font-bold text-sm">{u.name}</div>
                    <div className="text-slate-400">{u.email}</div>
                  </td>
                  <td className="p-4 font-bold">{u.role}</td>
                  <td className="p-4">
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold ${
                        u.status === 'ACTIVE' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-rose-500/20 text-rose-400'
                      }`}
                    >
                      {u.status}
                    </span>
                  </td>
                  <td className="p-4 flex gap-2">
                    {u.status !== 'ACTIVE' ? (
                      <button
                        type="button"
                        onClick={() => handleUserStatus(u.id, 'ACTIVE')}
                        className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-semibold"
                      >
                        Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleUserStatus(u.id, 'SUSPENDED')}
                        className="px-3 py-1.5 rounded-lg border border-rose-500/50 text-rose-400 font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* BOOKINGS & ESCROW */}
      {tab === 'bookings' && (
        <div className="space-y-3">
          {bookingsList.map((b) => (
            <div key={b.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex flex-col sm:flex-row justify-between gap-3 text-xs">
              <div>
                <span className="font-mono font-bold text-emerald-400">{b.bookingCode}</span> •{' '}
                <strong>{b.subject.name}</strong> ({b.student.user.name} → {b.teacher.user.name})
                <div className="text-slate-400 mt-1">
                  Status: <strong>{b.status}</strong> • Escrow: <strong>{b.escrowStatus}</strong> •{' '}
                  {formatDisplayMoney(b.totalPaidMinor, b.currency)}
                </div>
              </div>
              {b.escrowStatus === 'HELD_IN_ESCROW' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handleBookingOverride(b.id, 'RELEASE_ESCROW')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-bold"
                  >
                    Release Escrow
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBookingOverride(b.id, 'REFUND_STUDENT')}
                    className="px-3 py-1.5 rounded-lg border border-rose-500 text-rose-400 font-bold"
                  >
                    Refund Student
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* PAYOUTS */}
      {tab === 'payouts' && (
        <div className="space-y-3">
          {payoutsList.map((p) => (
            <div key={p.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex justify-between items-center text-xs">
              <div>
                <div className="font-bold text-sm">
                  {p.teacher.user.name} — {formatDisplayMoney(p.amountMinor, p.currency)}
                </div>
                <div className="text-slate-400">
                  {p.destinationType}: {p.destinationAccount} • Status: {p.status}
                </div>
              </div>
              {p.status === 'PENDING' && (
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => handlePayoutDecision(p.id, 'PAID')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-bold"
                  >
                    Mark Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePayoutDecision(p.id, 'REJECTED')}
                    className="px-3 py-1.5 rounded-lg border border-rose-500 text-rose-400 font-bold"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* DISPUTES */}
      {tab === 'disputes' && (
        <div className="space-y-3">
          {disputesList.map((d) => (
            <div key={d.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="font-bold text-sm">
                  {d.booking.bookingCode} • Opened by {d.openedBy.name} ({d.openedBy.role})
                </span>
                <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-400 font-bold">{d.status}</span>
              </div>
              <p className="text-slate-300">{d.reason}</p>
              {d.status === 'OPEN' && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => handleDisputeResolve(d.id, 'RESOLVED_REFUND')}
                    className="px-3 py-1.5 rounded-lg bg-rose-500 text-white font-bold"
                  >
                    Full Refund Student
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDisputeResolve(d.id, 'RESOLVED_SPLIT')}
                    className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold"
                  >
                    50/50 Split
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDisputeResolve(d.id, 'RESOLVED_RELEASE')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-bold"
                  >
                    Release to Teacher
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* POLICY & CMS SETTINGS */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form onSubmit={handleSaveSettings} className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-4">
            <h3 className="font-bold text-lg">Commission & Refund Policy</h3>
            <div className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <label className="text-slate-400">Platform Commission (%)</label>
                <input
                  type="number"
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-slate-400">100% Refund Window (hours)</label>
                <input
                  type="number"
                  value={fullRefundHours}
                  onChange={(e) => setFullRefundHours(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-slate-400">Partial Refund Cutoff (hours)</label>
                <input
                  type="number"
                  value={partialMinHours}
                  onChange={(e) => setPartialMinHours(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-slate-400">Partial Cancellation Fee (%)</label>
                <input
                  type="number"
                  value={partialFeePct}
                  onChange={(e) => setPartialFeePct(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
            </div>
            <button type="submit" className="px-5 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold">
              Save Policy Settings
            </button>
          </form>

          <div className="space-y-4">
            <form onSubmit={handleAddPromo} className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-3">
              <h3 className="font-bold">Create Promo Code</h3>
              <div className="flex gap-2">
                <input
                  required
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="SPRING20"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  value={promoPct}
                  onChange={(e) => setPromoPct(Number(e.target.value))}
                  className="w-20 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold">
                  Add %
                </button>
              </div>
            </form>

            <form onSubmit={handleAddSubject} className="rounded-2xl border border-slate-800 bg-slate-900 p-6 space-y-3">
              <h3 className="font-bold">Add Subject Category</h3>
              <div className="flex gap-2">
                <input
                  required
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="e.g., Robotics"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <input
                  required
                  value={subjectCat}
                  onChange={(e) => setSubjectCat(e.target.value)}
                  placeholder="Category"
                  className="w-28 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs"
                />
                <button type="submit" className="px-4 py-2 rounded-xl bg-amber-500 text-slate-950 text-xs font-bold">
                  Add
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400 uppercase">
              <tr>
                <th className="p-3">Time</th>
                <th className="p-3">Actor</th>
                <th className="p-3">Action</th>
                <th className="p-3">Target</th>
                <th className="p-3">IP</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {auditLogs.map((l) => (
                <tr key={l.id}>
                  <td className="p-3 font-mono text-slate-400">{new Date(l.createdAt).toLocaleString()}</td>
                  <td className="p-3">{l.actor?.email ?? l.actorRole}</td>
                  <td className="p-3 font-bold text-emerald-400">{l.action}</td>
                  <td className="p-3 font-mono">{l.targetType}:{l.targetId.slice(0, 10)}</td>
                  <td className="p-3 font-mono text-slate-500">{l.ipAddress ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
