'use client';

import React, { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Activity,
  BadgeCheck,
  DollarSign,
  FileText,
  Gavel,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  Server,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useApp } from '@/components/providers/AppProviders';
import { API_BASE_URL, webApi } from '@/lib/api';
import { getSwrCache, isAbortError, swrGet } from '@/lib/swr';
import type { AdminAnalyticsPayload } from '@/components/admin/AdminAnalyticsSection';

const AdminAnalyticsSection = dynamic(
  () =>
    import('@/components/admin/AdminAnalyticsSection').then(
      (m) => m.AdminAnalyticsSection,
    ),
  {
    loading: () => (
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-pulse">
        <div className="lg:col-span-8 h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
        <div className="lg:col-span-4 h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    ),
  },
);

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

const SystemHealthPanel = dynamic(
  () =>
    import('@/components/admin/SystemHealthPanel').then(
      (m) => m.SystemHealthPanel,
    ),
  {
    loading: () => (
      <div className="h-72 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse" />
    ),
  },
);

type AdminTab =
  | 'overview'
  | 'system-health'
  | 'kyc'
  | 'users'
  | 'bookings'
  | 'payouts'
  | 'disputes'
  | 'settings'
  | 'audit'
  | 'security';

export default function AdminPortalPage() {
  const { user, loadingUser, formatDisplayMoney, notify } = useApp();
  const [tab, setTab] = useState<AdminTab>('overview');
  const [loadingData, setLoadingData] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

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

  const [analytics, setAnalytics] = useState<AdminAnalyticsPayload | null>(null);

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
  const [userSearch, setUserSearch] = useState('');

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
  const [auditSearch, setAuditSearch] = useState('');

  const [rejectKycTeacherId, setRejectKycTeacherId] = useState<string | null>(null);
  const [rejectKycNotes, setRejectKycNotes] = useState('');

  const [commissionPct, setCommissionPct] = useState(15);
  const [fullRefundHours, setFullRefundHours] = useState(12);
  const [partialMinHours, setPartialMinHours] = useState(2);
  const [partialFeePct, setPartialFeePct] = useState(50);

  const [promoCode, setPromoCode] = useState('');
  const [promoPct, setPromoPct] = useState(15);
  const [subjectName, setSubjectName] = useState('');
  const [subjectCat, setSubjectCat] = useState('STEM');

  const loadAdminData = useCallback(async (force = false, signal?: AbortSignal) => {
    const cOv = getSwrCache<typeof overview>('/api/v1/admin/overview');
    const cAn = getSwrCache<AdminAnalyticsPayload>('/api/v1/admin/analytics');
    const cKyc = getSwrCache<{ teachers: typeof kycTeachers }>('/api/v1/admin/kyc');
    const cUsr = getSwrCache<{ users: typeof usersList }>('/api/v1/admin/users');
    const cBks = getSwrCache<{ bookings: typeof bookingsList }>('/api/v1/admin/bookings');
    const cPay = getSwrCache<{ payouts: typeof payoutsList }>('/api/v1/admin/payouts');
    const cDisp = getSwrCache<{ disputes: typeof disputesList }>('/api/v1/admin/disputes');
    const cCfg = getSwrCache<{
      settings: {
        platformCommissionBps: number;
        fullRefundHours: number;
        partialRefundMinHours: number;
        partialRefundFeeBps: number;
      };
    }>('/api/v1/admin/settings');
    const cLogs = getSwrCache<{ logs: typeof auditLogs }>('/api/v1/admin/audit-logs');

    if (cOv && cKyc && cUsr && cBks && cPay && cDisp && cCfg && cLogs) {
      setOverview(cOv.data);
      setAnalytics(cAn?.data ?? null);
      setKycTeachers(cKyc.data.teachers ?? []);
      setUsersList(cUsr.data.users ?? []);
      setBookingsList(cBks.data.bookings ?? []);
      setPayoutsList(cPay.data.payouts ?? []);
      setDisputesList(cDisp.data.disputes ?? []);
      setAuditLogs(cLogs.data.logs ?? []);
      setCommissionPct(cCfg.data.settings.platformCommissionBps / 100);
      setFullRefundHours(cCfg.data.settings.fullRefundHours);
      setPartialMinHours(cCfg.data.settings.partialRefundMinHours);
      setPartialFeePct(cCfg.data.settings.partialRefundFeeBps / 100);
      setLoadingData(false);
    } else {
      setLoadingData(true);
    }

    setLoadError(null);
    try {
      const dedup = force ? 0 : 12000;
      const [ov, an, kyc, usr, bks, pay, disp, cfg, logs] = await Promise.all([
        swrGet<typeof overview>('/api/v1/admin/overview', { dedupIntervalMs: dedup, force, signal }),
        swrGet<AdminAnalyticsPayload>('/api/v1/admin/analytics', { dedupIntervalMs: dedup, force, signal }).catch(() => null),
        swrGet<{ teachers: typeof kycTeachers }>('/api/v1/admin/kyc', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{ users: typeof usersList }>('/api/v1/admin/users', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{ bookings: typeof bookingsList }>('/api/v1/admin/bookings', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{ payouts: typeof payoutsList }>('/api/v1/admin/payouts', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{ disputes: typeof disputesList }>('/api/v1/admin/disputes', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{
          settings: {
            platformCommissionBps: number;
            fullRefundHours: number;
            partialRefundMinHours: number;
            partialRefundFeeBps: number;
          };
        }>('/api/v1/admin/settings', { dedupIntervalMs: dedup, force, signal }),
        swrGet<{ logs: typeof auditLogs }>('/api/v1/admin/audit-logs', { dedupIntervalMs: dedup, force, signal }),
      ]);
      if (signal?.aborted) return;

      setOverview(ov);
      setAnalytics(an);
      setKycTeachers(kyc.teachers ?? []);
      setUsersList(usr.users ?? []);
      setBookingsList(bks.bookings ?? []);
      setPayoutsList(pay.payouts ?? []);
      setDisputesList(disp.disputes ?? []);
      setAuditLogs(logs.logs ?? []);
      setCommissionPct(cfg.settings.platformCommissionBps / 100);
      setFullRefundHours(cfg.settings.fullRefundHours);
      setPartialMinHours(cfg.settings.partialRefundMinHours);
      setPartialFeePct(cfg.settings.partialRefundFeeBps / 100);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) return;
      setLoadError(
        err instanceof Error ? err.message : 'Unable to load Admin Command data.',
      );
    } finally {
      if (!signal?.aborted) setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (user?.role === 'ADMIN') {
      const controller = new AbortController();
      void loadAdminData(false, controller.signal);
      return () => controller.abort();
    } else if (!loadingUser) {
      setLoadingData(false);
    }
  }, [user?.id, user?.role, loadingUser, loadAdminData]);

  const handleApproveKyc = async (teacherId: string) => {
    setBusyKey(`kyc_${teacherId}`);
    try {
      await webApi.patch(`/api/v1/admin/kyc/${teacherId}`, {
        status: 'APPROVED',
        notes: 'Verified by Admin Command',
        isFeatured: true,
      });
      notify('success', 'Teacher KYC marked APPROVED.');
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const submitRejectKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectKycTeacherId) return;
    setBusyKey(`kyc_${rejectKycTeacherId}`);
    try {
      await webApi.patch(`/api/v1/admin/kyc/${rejectKycTeacherId}`, {
        status: 'REJECTED',
        notes: rejectKycNotes.trim() || 'Incomplete credentials',
        isFeatured: false,
      });
      notify('info', 'Teacher KYC marked REJECTED.');
      setRejectKycTeacherId(null);
      setRejectKycNotes('');
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleUserStatus = async (userId: string, status: 'ACTIVE' | 'SUSPENDED' | 'BANNED') => {
    setBusyKey(`user_${userId}`);
    try {
      await webApi.patch(`/api/v1/admin/users/${userId}`, {
        status,
        reason: `Admin status change to ${status}`,
      });
      notify('success', `User updated to ${status}.`);
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Update failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleBookingOverride = async (
    bookingId: string,
    action: 'RELEASE_ESCROW' | 'REFUND_STUDENT',
  ) => {
    setBusyKey(`booking_${bookingId}`);
    try {
      await webApi.post(`/api/v1/admin/bookings/${bookingId}/override`, {
        action,
        reason: `Admin override: ${action}`,
      });
      notify('success', `Booking action ${action} executed.`);
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Override failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handlePayoutDecision = async (payoutId: string, status: 'PAID' | 'REJECTED') => {
    setBusyKey(`payout_${payoutId}`);
    try {
      await webApi.patch(`/api/v1/admin/payouts/${payoutId}`, {
        status,
        referenceId: status === 'PAID' ? `UTR-${Date.now()}` : undefined,
        notes: status === 'REJECTED' ? 'Bank/UPI details mismatch' : 'Settled by Admin',
      });
      notify('success', `Payout marked ${status}.`);
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Payout update failed.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDisputeResolve = async (
    disputeId: string,
    resolution: 'RESOLVED_REFUND' | 'RESOLVED_RELEASE' | 'RESOLVED_SPLIT',
  ) => {
    setBusyKey(`dispute_${disputeId}`);
    try {
      await webApi.post(`/api/v1/admin/disputes/${disputeId}/resolve`, {
        resolution,
        resolutionNotes: `Settled by Super Admin via ${resolution}`,
      });
      notify('success', `Dispute resolved: ${resolution}`);
      await loadAdminData(true);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Failed to resolve dispute.');
    } finally {
      setBusyKey(null);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('save_settings');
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
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyKey('add_promo');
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
    } finally {
      setBusyKey(null);
    }
  };

  const handleAddSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const slug = subjectName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    setBusyKey('add_subject');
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
    } finally {
      setBusyKey(null);
    }
  };

  if (loadingUser) {
    return (
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6 animate-pulse">
        <div className="h-10 w-72 rounded-xl bg-slate-200 dark:bg-slate-800" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
            />
          ))}
        </div>
        <div className="h-72 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900" />
      </div>
    );
  }

  if (!user || user.role !== 'ADMIN') {
    return (
      <div className="mx-auto max-w-xl px-4 py-16 text-center space-y-4">
        <ShieldCheck className="h-12 w-12 text-amber-500 mx-auto" />
        <h1 className="text-2xl font-bold text-slate-900 dark:text-white">
          Administrative Access Only
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          This command center enforces strict RBAC (ADMIN role required). Sign in as Super Admin to manage KYC, users, escrow, payouts, disputes, and audit logs.
        </p>
        <Link
          href="/login"
          className="inline-block px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm"
        >
          Sign In as Admin
        </Link>
      </div>
    );
  }

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Overview', icon: Activity },
    { id: 'system-health', label: 'System Health & Scale', icon: Server },
    { id: 'kyc', label: `KYC (${overview?.kpis.pendingKycCount ?? 0})`, icon: BadgeCheck },
    { id: 'users', label: 'Users & RBAC', icon: Users },
    { id: 'bookings', label: 'Bookings & Escrow', icon: FileText },
    { id: 'payouts', label: `Payouts (${overview?.kpis.pendingPayoutsCount ?? 0})`, icon: DollarSign },
    { id: 'disputes', label: `Disputes (${overview?.kpis.openDisputesCount ?? 0})`, icon: Gavel },
    { id: 'settings', label: 'Policy & CMS', icon: Settings },
    { id: 'audit', label: 'Audit Logs', icon: Lock },
    { id: 'security', label: 'Security & 2FA', icon: ShieldCheck },
  ];

  const filteredUsers = usersList.filter(
    (u) =>
      !userSearch.trim() ||
      u.name.toLowerCase().includes(userSearch.toLowerCase()) ||
      u.email.toLowerCase().includes(userSearch.toLowerCase()),
  );

  const filteredLogs = auditLogs.filter(
    (l) =>
      !auditSearch.trim() ||
      l.action.toLowerCase().includes(auditSearch.toLowerCase()) ||
      (l.actor?.email ?? l.actorRole).toLowerCase().includes(auditSearch.toLowerCase()),
  );

  return (
    <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 py-10 space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <span className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
            Complete System Access • Audited Session
          </span>
          <div className="flex items-center gap-3">
            <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white">
              Admin Command Center
            </h1>
            <button
              type="button"
              onClick={() => void loadAdminData(true)}
              title="Refresh all admin data"
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${loadingData ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                tab === t.id
                  ? 'bg-emerald-500 text-white'
                  : 'border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <t.icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          ))}
        </div>
      </div>

      {loadError && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-3">
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => void loadAdminData(true)}
            className="px-3 py-1.5 rounded-lg bg-amber-500 text-slate-950 font-bold"
          >
            Retry
          </button>
        </div>
      )}

      {/* OVERVIEW */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {loadingData && !overview ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[1, 2, 3, 4].map((idx) => (
                <div
                  key={idx}
                  className="h-24 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 animate-pulse"
                />
              ))}
            </div>
          ) : overview ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {[
                {
                  label: 'Gross Tuition Volume',
                  val: formatDisplayMoney(overview.kpis.grossVolumeMinor, 'INR'),
                  accent: 'text-emerald-600 dark:text-emerald-400',
                },
                {
                  label: 'Platform Commission Revenue',
                  val: formatDisplayMoney(overview.kpis.platformRevenueMinor, 'INR'),
                  accent: 'text-amber-600 dark:text-amber-400',
                },
                {
                  label: 'Total Students / Teachers',
                  val: `${overview.kpis.totalStudents} / ${overview.kpis.totalTeachers}`,
                  accent: 'text-slate-900 dark:text-white',
                },
                {
                  label: 'Active / Paid Bookings',
                  val: `${overview.kpis.activeBookingsCount} / ${overview.kpis.paidBookingsCount}`,
                  accent: 'text-sky-600 dark:text-sky-400',
                },
              ].map((k) => (
                <div
                  key={k.label}
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5"
                >
                  <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                    {k.label}
                  </div>
                  <div className={`text-2xl font-extrabold mt-1 ${k.accent}`}>{k.val}</div>
                </div>
              ))}
            </div>
          ) : null}

          <AdminAnalyticsSection analytics={analytics} loading={loadingData} />
        </div>
      )}

      {/* SYSTEM HEALTH & SCALE */}
      {tab === 'system-health' && <SystemHealthPanel />}

      {/* KYC QUEUE */}
      {tab === 'kyc' && (
        <div className="space-y-4">
          {kycTeachers.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
              No teachers in the KYC queue right now.
            </div>
          ) : (
            kycTeachers.map((t) => (
              <div
                key={t.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col md:flex-row justify-between gap-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-lg text-slate-900 dark:text-white">
                      {t.user.name}
                    </span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold">
                      {t.kycStatus}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t.user.email} • {t.city} • {formatDisplayMoney(t.hourlyRateMinor, 'INR')}/hr
                  </p>
                  <p className="text-sm text-slate-700 dark:text-slate-300">{t.headline}</p>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {t.documents.map((d) => (
                      <a
                        key={d.id}
                        href={`${API_BASE_URL}/api/v1/admin/documents/${d.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-xs px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                      >
                        View {d.originalFilename}
                      </a>
                    ))}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyKey === `kyc_${t.id}`}
                    onClick={() => void handleApproveKyc(t.id)}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1"
                  >
                    {busyKey === `kyc_${t.id}` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    Approve & Feature
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `kyc_${t.id}`}
                    onClick={() => {
                      setRejectKycTeacherId(t.id);
                      setRejectKycNotes('');
                    }}
                    className="px-4 py-2 rounded-xl border border-rose-500/50 text-rose-600 dark:text-rose-400 text-xs font-bold hover:bg-rose-500/10"
                  >
                    Reject
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* USERS & RBAC */}
      {tab === 'users' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 max-w-sm">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={userSearch}
              onChange={(e) => setUserSearch(e.target.value)}
              placeholder="Search users by name or email..."
              className="w-full bg-transparent text-xs text-slate-900 dark:text-white outline-none"
            />
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase bg-slate-50 dark:bg-slate-950/60">
                <tr>
                  <th className="p-4">Name / Email</th>
                  <th className="p-4">Role</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredUsers.map((u) => (
                  <tr key={u.id}>
                    <td className="p-4">
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{u.name}</div>
                      <div className="text-slate-600 dark:text-slate-400">{u.email}</div>
                    </td>
                    <td className="p-4 font-bold text-slate-800 dark:text-slate-200">{u.role}</td>
                    <td className="p-4">
                      <span
                        className={`px-2 py-0.5 rounded-full font-bold ${
                          u.status === 'ACTIVE'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {u.status}
                      </span>
                    </td>
                    <td className="p-4 flex gap-2">
                      {u.status !== 'ACTIVE' ? (
                        <button
                          type="button"
                          disabled={busyKey === `user_${u.id}`}
                          onClick={() => void handleUserStatus(u.id, 'ACTIVE')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-semibold"
                        >
                          Activate
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyKey === `user_${u.id}`}
                          onClick={() => void handleUserStatus(u.id, 'SUSPENDED')}
                          className="px-3 py-1.5 rounded-lg border border-rose-500/50 text-rose-600 dark:text-rose-400 font-semibold hover:bg-rose-500/10"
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
        </div>
      )}

      {/* BOOKINGS & ESCROW */}
      {tab === 'bookings' && (
        <div className="space-y-3">
          {bookingsList.map((b) => (
            <div
              key={b.id}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row justify-between gap-3 text-xs"
            >
              <div className="text-slate-800 dark:text-slate-200">
                <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {b.bookingCode}
                </span>{' '}
                • <strong>{b.subject.name}</strong> ({b.student.user.name} → {b.teacher.user.name})
                <div className="text-slate-600 dark:text-slate-400 mt-1">
                  Status: <strong>{b.status}</strong> • Escrow: <strong>{b.escrowStatus}</strong> •{' '}
                  {formatDisplayMoney(b.totalPaidMinor, b.currency)}
                </div>
              </div>
              {b.escrowStatus === 'HELD_IN_ESCROW' && (
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={busyKey === `booking_${b.id}`}
                    onClick={() => void handleBookingOverride(b.id, 'RELEASE_ESCROW')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold"
                  >
                    Release Escrow
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `booking_${b.id}`}
                    onClick={() => void handleBookingOverride(b.id, 'REFUND_STUDENT')}
                    className="px-3 py-1.5 rounded-lg border border-rose-500 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/10"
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
          {payoutsList.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
              No payout requests yet.
            </div>
          ) : (
            payoutsList.map((p) => (
              <div
                key={p.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-col sm:flex-row justify-between sm:items-center gap-3 text-xs"
              >
                <div>
                  <div className="font-bold text-sm text-slate-900 dark:text-white">
                    {p.teacher.user.name} — {formatDisplayMoney(p.amountMinor, p.currency)}
                  </div>
                  <div className="text-slate-600 dark:text-slate-400">
                    {p.destinationType}: {p.destinationAccount} • Status: {p.status}
                  </div>
                </div>
                {p.status === 'PENDING' && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyKey === `payout_${p.id}`}
                      onClick={() => void handlePayoutDecision(p.id, 'PAID')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold"
                    >
                      Mark Paid
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `payout_${p.id}`}
                      onClick={() => void handlePayoutDecision(p.id, 'REJECTED')}
                      className="px-3 py-1.5 rounded-lg border border-rose-500 text-rose-600 dark:text-rose-400 font-bold hover:bg-rose-500/10"
                    >
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* DISPUTES */}
      {tab === 'disputes' && (
        <div className="space-y-3">
          {disputesList.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-10 text-center text-sm text-slate-600 dark:text-slate-400">
              No disputes filed.
            </div>
          ) : (
            disputesList.map((d) => (
              <div
                key={d.id}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-xs"
              >
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-bold text-sm text-slate-900 dark:text-white">
                    {d.booking.bookingCode} • Opened by {d.openedBy.name} ({d.openedBy.role})
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 font-bold">
                    {d.status}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-300">{d.reason}</p>
                {d.status === 'OPEN' && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busyKey === `dispute_${d.id}`}
                      onClick={() => void handleDisputeResolve(d.id, 'RESOLVED_REFUND')}
                      className="px-3 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white font-bold"
                    >
                      Full Refund Student
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dispute_${d.id}`}
                      onClick={() => void handleDisputeResolve(d.id, 'RESOLVED_SPLIT')}
                      className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-bold"
                    >
                      50/50 Split
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `dispute_${d.id}`}
                      onClick={() => void handleDisputeResolve(d.id, 'RESOLVED_RELEASE')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white font-bold"
                    >
                      Release to Teacher
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      )}

      {/* POLICY & CMS SETTINGS */}
      {tab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <form
            onSubmit={handleSaveSettings}
            className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
          >
            <h3 className="font-bold text-lg text-slate-900 dark:text-white">
              Commission & Refund Policy
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="text-slate-600 dark:text-slate-400">
                  Platform Commission (%)
                </label>
                <input
                  type="number"
                  value={commissionPct}
                  onChange={(e) => setCommissionPct(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400">
                  100% Refund Window (hours)
                </label>
                <input
                  type="number"
                  value={fullRefundHours}
                  onChange={(e) => setFullRefundHours(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400">
                  Partial Refund Cutoff (hours)
                </label>
                <input
                  type="number"
                  value={partialMinHours}
                  onChange={(e) => setPartialMinHours(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                />
              </div>
              <div>
                <label className="text-slate-600 dark:text-slate-400">
                  Partial Cancellation Fee (%)
                </label>
                <input
                  type="number"
                  value={partialFeePct}
                  onChange={(e) => setPartialFeePct(Number(e.target.value))}
                  className="w-full mt-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none"
                />
              </div>
            </div>
            <button
              type="submit"
              disabled={busyKey === 'save_settings'}
              className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
            >
              {busyKey === 'save_settings' && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Policy Settings
            </button>
          </form>

          <div className="space-y-4">
            <form
              onSubmit={handleAddPromo}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
            >
              <h3 className="font-bold text-slate-900 dark:text-white">Create Promo Code</h3>
              <div className="flex gap-2">
                <input
                  required
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="SPRING20"
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
                <input
                  type="number"
                  value={promoPct}
                  onChange={(e) => setPromoPct(Number(e.target.value))}
                  className="w-20 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={busyKey === 'add_promo'}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-xs font-bold"
                >
                  Add %
                </button>
              </div>
            </form>

            <form
              onSubmit={handleAddSubject}
              className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
            >
              <h3 className="font-bold text-slate-900 dark:text-white">Add Subject Category</h3>
              <div className="flex gap-2">
                <input
                  required
                  value={subjectName}
                  onChange={(e) => setSubjectName(e.target.value)}
                  placeholder="e.g., Robotics"
                  className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
                <input
                  required
                  value={subjectCat}
                  onChange={(e) => setSubjectCat(e.target.value)}
                  placeholder="Category"
                  className="w-28 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={busyKey === 'add_subject'}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 text-xs font-bold"
                >
                  Add
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* AUDIT LOGS */}
      {tab === 'audit' && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-3.5 py-2 max-w-sm">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              value={auditSearch}
              onChange={(e) => setAuditSearch(e.target.value)}
              placeholder="Filter audit logs by action or actor..."
              className="w-full bg-transparent text-xs text-slate-900 dark:text-white outline-none"
            />
          </div>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 uppercase bg-slate-50 dark:bg-slate-950/60">
                <tr>
                  <th className="p-3">Time</th>
                  <th className="p-3">Actor</th>
                  <th className="p-3">Action</th>
                  <th className="p-3">Target</th>
                  <th className="p-3">IP</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="p-3 font-mono text-slate-600 dark:text-slate-400">
                      {new Date(l.createdAt).toLocaleString()}
                    </td>
                    <td className="p-3 text-slate-800 dark:text-slate-200">
                      {l.actor?.email ?? l.actorRole}
                    </td>
                    <td className="p-3 font-bold text-emerald-600 dark:text-emerald-400">
                      {l.action}
                    </td>
                    <td className="p-3 font-mono text-slate-700 dark:text-slate-300">
                      {l.targetType}:{l.targetId.slice(0, 10)}
                    </td>
                    <td className="p-3 font-mono text-slate-500 dark:text-slate-400">
                      {l.ipAddress ?? '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* SECURITY & 2FA */}
      {tab === 'security' && <SecuritySettingsPanel />}

      {/* REJECT KYC MODAL */}
      {rejectKycTeacherId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={submitRejectKyc}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                Reject Teacher KYC
              </h3>
              <button
                type="button"
                onClick={() => setRejectKycTeacherId(null)}
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <textarea
              required
              minLength={5}
              rows={3}
              value={rejectKycNotes}
              onChange={(e) => setRejectKycNotes(e.target.value)}
              placeholder="Explain why KYC documents were rejected..."
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-sm text-slate-900 dark:text-white outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectKycTeacherId(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-600 dark:text-slate-400"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyKey === `kyc_${rejectKycTeacherId}`}
                className="px-5 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                {busyKey === `kyc_${rejectKycTeacherId}` && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Confirm Rejection
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
