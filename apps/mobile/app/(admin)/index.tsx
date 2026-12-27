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
  formatMoney,
  type AccountStatus,
  type CurrencyCode,
  type UserRole,
} from '@tutorpulse/shared';
import { useMobileAuth } from '../../src/context/MobileAuthContext';
import {
  ConfirmModal,
  FeedbackBanner,
  NotificationsModal,
  PortalHeader,
  RoleGuard,
  StatusBadge,
} from '../../src/components/ui';
import { formatBookingDateTime } from '../../src/lib/dates';
import { getErrorMessage, mobileApi } from '../../src/lib/mobile-api';
import { colors, radius } from '../../src/theme/tokens';

interface AdminKpis {
  totalStudents: number;
  totalTeachers: number;
  pendingKycCount: number;
  activeBookingsCount: number;
  openDisputesCount: number;
  pendingPayoutsCount: number;
  grossVolumeMinor: number;
  platformRevenueMinor: number;
  paidBookingsCount: number;
}

interface AdminKycTeacher {
  id: string;
  headline: string;
  city: string;
  hourlyRateMinor: number;
  currency: CurrencyCode;
  kycStatus: string;
  isFeatured: boolean;
  user: { id: string; name: string; email: string; phone?: string | null; status: string };
  documents: Array<{ id: string; docType: string; originalFilename: string }>;
  subjects: Array<{ subject: { name: string } }>;
}

interface AdminPayout {
  id: string;
  amountMinor: number;
  currency: CurrencyCode;
  destinationType: string;
  destinationAccount: string;
  status: string;
  referenceId?: string | null;
  adminNotes?: string | null;
  createdAt: string;
  teacher: { user: { id: string; name: string; email: string } };
}

interface AdminUserItem {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  totpEnabled: boolean;
  wallet?: { availableMinor: number; pendingEscrowMinor: number; currency: CurrencyCode } | null;
  teacherProfile?: { id: string; kycStatus: string; hourlyRateMinor: number } | null;
}

interface AdminDispute {
  id: string;
  reason: string;
  status: string;
  resolutionNotes?: string | null;
  createdAt: string;
  openedBy: { id: string; name: string; role: string };
  booking: {
    id: string;
    bookingCode: string;
    totalPaidMinor: number;
    teacherNetMinor: number;
    currency: CurrencyCode;
    mode: string;
    subject: { name: string };
    student: { user: { name: string } };
    teacher: { user: { name: string } };
    otps: Array<{ otpType: string; verifiedAt: string | null }>;
  };
}

interface AdminRecentBooking {
  id: string;
  bookingCode: string;
  status: string;
  totalPaidMinor: number;
  currency: CurrencyCode;
  startTime: string;
  subject: { name: string };
  student: { user: { name: string } };
  teacher: { user: { name: string } };
}

interface AdminAnalyticsPayload {
  daily: Array<{
    date: string;
    label: string;
    bookingsCount: number;
    completedCount: number;
    grossVolumeMinor: number;
    platformRevenueMinor: number;
  }>;
  monthly: Array<{
    month: string;
    label: string;
    bookingsCount: number;
    completedCount: number;
    grossVolumeMinor: number;
    platformRevenueMinor: number;
  }>;
  topSubjects: Array<{
    subjectId: string;
    name: string;
    category: string;
    bookingsCount: number;
    grossVolumeMinor: number;
    platformRevenueMinor: number;
  }>;
  statusBreakdown: Array<{ status: string; count: number }>;
  modeBreakdown: { ONLINE: number; IN_PERSON: number };
}

function AdminCommandContent() {
  const { user: currentUser } = useMobileAuth();
  const [tab, setTab] = useState<'overview' | 'kyc' | 'payouts' | 'users' | 'disputes'>('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(
    null,
  );
  const [unreadCount, setUnreadCount] = useState(0);
  const [showNotifications, setShowNotifications] = useState(false);

  const [kpis, setKpis] = useState<AdminKpis | null>(null);
  const [recentBookings, setRecentBookings] = useState<AdminRecentBooking[]>([]);
  const [analytics, setAnalytics] = useState<AdminAnalyticsPayload | null>(null);

  const [kycFilter, setKycFilter] = useState<'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'ALL'>(
    'PENDING_REVIEW',
  );
  const [kycList, setKycList] = useState<AdminKycTeacher[]>([]);
  const [kycNotesMap, setKycNotesMap] = useState<Record<string, string>>({});
  const [kycFeaturedMap, setKycFeaturedMap] = useState<Record<string, boolean>>({});

  const [payoutFilter, setPayoutFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const [payouts, setPayouts] = useState<AdminPayout[]>([]);
  const [payoutActionTarget, setPayoutActionTarget] = useState<{
    payout: AdminPayout;
    decision: 'PAID' | 'REJECTED' | 'APPROVED';
  } | null>(null);
  const [payoutRefInput, setPayoutRefInput] = useState('');
  const [payoutNotesInput, setPayoutNotesInput] = useState('');
  const [payoutBusy, setPayoutBusy] = useState(false);

  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<'ALL' | UserRole>('ALL');
  const [users, setUsers] = useState<AdminUserItem[]>([]);
  const [statusToggleTarget, setStatusToggleTarget] = useState<AdminUserItem | null>(null);
  const [statusToggleBusy, setStatusToggleBusy] = useState(false);

  const [disputeFilter, setDisputeFilter] = useState<'OPEN' | 'ALL'>('OPEN');
  const [disputes, setDisputes] = useState<AdminDispute[]>([]);
  const [resolveTarget, setResolveTarget] = useState<AdminDispute | null>(null);
  const [resolution, setResolution] = useState<
    'RESOLVED_REFUND' | 'RESOLVED_RELEASE' | 'RESOLVED_SPLIT'
  >('RESOLVED_SPLIT');
  const [splitRefundMajor, setSplitRefundMajor] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [resolveBusy, setResolveBusy] = useState(false);

  const loadCoreAdmin = useCallback(async () => {
    try {
      const [ov, pay, disp, anRes, nRes] = await Promise.all([
        mobileApi.get<{ kpis: AdminKpis; recentBookings: AdminRecentBooking[] }>(
          '/api/v1/admin/overview',
        ),
        mobileApi.get<{ payouts: AdminPayout[] }>('/api/v1/admin/payouts'),
        mobileApi.get<{ disputes: AdminDispute[] }>('/api/v1/admin/disputes'),
        mobileApi
          .get<AdminAnalyticsPayload>('/api/v1/admin/analytics')
          .catch(() => null),
        mobileApi
          .get<{ notifications: Array<{ isRead: boolean }>; unreadCount?: number }>(
            '/api/v1/notifications',
          )
          .catch(() => ({ notifications: [], unreadCount: 0 })),
      ]);

      setKpis(ov.kpis);
      setRecentBookings(ov.recentBookings);
      setPayouts(pay.payouts);
      setDisputes(disp.disputes);
      setAnalytics(anRes);

      const nCount =
        typeof nRes.unreadCount === 'number'
          ? nRes.unreadCount
          : nRes.notifications.filter((n) => !n.isRead).length;
      setUnreadCount(nCount);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to load Admin Command data.'),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  const loadKyc = useCallback(async () => {
    try {
      const kycQs = kycFilter === 'ALL' ? '' : `?status=${kycFilter}`;
      const kyc = await mobileApi.get<{ teachers: AdminKycTeacher[] }>(
        `/api/v1/admin/kyc${kycQs}`,
      );
      setKycList(kyc.teachers);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to load KYC queue.'),
      });
    }
  }, [kycFilter]);

  const loadUsers = useCallback(async () => {
    try {
      const userQs = new URLSearchParams();
      if (userSearch.trim()) userQs.set('q', userSearch.trim());
      if (userRoleFilter !== 'ALL') userQs.set('role', userRoleFilter);
      const userQuery = userQs.toString() ? `?${userQs.toString()}` : '';
      const usr = await mobileApi.get<{ users: AdminUserItem[] }>(
        `/api/v1/admin/users${userQuery}`,
      );
      setUsers(usr.users);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to search users.'),
      });
    }
  }, [userSearch, userRoleFilter]);

  const loadAdmin = useCallback(async () => {
    await Promise.all([loadCoreAdmin(), loadKyc(), loadUsers()]);
  }, [loadCoreAdmin, loadKyc, loadUsers]);

  useEffect(() => {
    void loadCoreAdmin();
  }, [loadCoreAdmin]);

  useEffect(() => {
    void loadKyc();
  }, [loadKyc]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadUsers();
    }, 250);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await loadAdmin();
    } finally {
      setRefreshing(false);
    }
  };

  const handleKycDecision = async (
    teacher: AdminKycTeacher,
    status: 'APPROVED' | 'REJECTED',
  ) => {
    const notes = (kycNotesMap[teacher.id] ?? '').trim();
    if (status === 'REJECTED' && notes.length < 3) {
      setBanner({
        type: 'error',
        message: 'Enter rejection feedback notes before rejecting KYC.',
      });
      return;
    }

    try {
      await mobileApi.patch(`/api/v1/admin/kyc/${teacher.id}`, {
        status,
        notes:
          notes ||
          (status === 'APPROVED' ? 'Approved via Admin Mobile' : 'Please resubmit documents'),
        isFeatured: kycFeaturedMap[teacher.id] ?? teacher.isFeatured,
      });
      setBanner({
        type: 'success',
        message: `${teacher.user.name} KYC ${status.toLowerCase()}.`,
      });
      await loadAdmin();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'KYC decision failed.'),
      });
    }
  };

  const handlePayoutDecision = async () => {
    if (!payoutActionTarget) return;
    const { payout, decision } = payoutActionTarget;
    if (decision === 'REJECTED' && payoutNotesInput.trim().length < 3) {
      setBanner({
        type: 'error',
        message: 'Provide a brief note explaining payout rejection.',
      });
      return;
    }

    setPayoutBusy(true);
    try {
      await mobileApi.patch(`/api/v1/admin/payouts/${payout.id}`, {
        status: decision,
        ...(decision === 'PAID'
          ? { referenceId: payoutRefInput.trim() || `MOB-${Date.now()}` }
          : {}),
        ...(payoutNotesInput.trim() ? { notes: payoutNotesInput.trim() } : {}),
      });
      setPayoutActionTarget(null);
      setPayoutRefInput('');
      setPayoutNotesInput('');
      setBanner({
        type: 'success',
        message: `Payout for ${payout.teacher.user.name} marked ${decision}.`,
      });
      await loadAdmin();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Payout update failed.'),
      });
    } finally {
      setPayoutBusy(false);
    }
  };

  const handleToggleUserStatus = async () => {
    if (!statusToggleTarget) return;
    const nextStatus: AccountStatus =
      statusToggleTarget.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setStatusToggleBusy(true);
    try {
      await mobileApi.patch(`/api/v1/admin/users/${statusToggleTarget.id}`, {
        status: nextStatus,
        reason: `Admin mobile status toggle to ${nextStatus}`,
      });
      const email = statusToggleTarget.email;
      setStatusToggleTarget(null);
      setBanner({
        type: 'success',
        message: `${email} is now ${nextStatus}.`,
      });
      await loadAdmin();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to update user status.'),
      });
    } finally {
      setStatusToggleBusy(false);
    }
  };

  const handleRevokeUserSessions = async (usr: AdminUserItem) => {
    try {
      await mobileApi.post(`/api/v1/admin/users/${usr.id}/revoke-sessions`, {});
      setBanner({
        type: 'info',
        message: `Revoked all active sessions for ${usr.email}.`,
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not revoke sessions.'),
      });
    }
  };

  const handleResolveDispute = async () => {
    if (!resolveTarget) return;
    if (resolutionNotes.trim().length < 5) {
      setBanner({
        type: 'error',
        message: 'Provide resolution notes (min 5 chars).',
      });
      return;
    }

    const studentRefundMinor =
      resolution === 'RESOLVED_SPLIT'
        ? Math.round((Number(splitRefundMajor) || 0) * 100)
        : undefined;

    if (
      resolution === 'RESOLVED_SPLIT' &&
      (studentRefundMinor === undefined ||
        studentRefundMinor < 0 ||
        studentRefundMinor > resolveTarget.booking.totalPaidMinor)
    ) {
      setBanner({
        type: 'error',
        message: 'Split refund amount must be between 0 and total paid.',
      });
      return;
    }

    setResolveBusy(true);
    try {
      await mobileApi.post(`/api/v1/admin/disputes/${resolveTarget.id}/resolve`, {
        resolution,
        resolutionNotes: resolutionNotes.trim(),
        ...(studentRefundMinor !== undefined ? { studentRefundMinor } : {}),
      });
      const code = resolveTarget.booking.bookingCode;
      setResolveTarget(null);
      setResolutionNotes('');
      setSplitRefundMajor('');
      setBanner({
        type: 'success',
        message: `Dispute for ${code} resolved (${resolution}).`,
      });
      await loadAdmin();
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Dispute resolution failed.'),
      });
    } finally {
      setResolveBusy(false);
    }
  };

  const visiblePayouts =
    payoutFilter === 'PENDING'
      ? payouts.filter((p) => p.status === 'PENDING' || p.status === 'APPROVED')
      : payouts;

  const visibleDisputes =
    disputeFilter === 'OPEN'
      ? disputes.filter((d) => d.status === 'OPEN' || d.status === 'UNDER_REVIEW')
      : disputes;

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.emerald} />
      }
      keyboardShouldPersistTaps="handled"
    >
      <PortalHeader
        title="Admin Command"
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

      {/* Command Tabs */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.hScroll}>
        {(
          [
            ['overview', 'Overview'],
            ['kyc', `KYC (${kpis?.pendingKycCount ?? 0})`],
            ['payouts', `Payouts (${kpis?.pendingPayoutsCount ?? 0})`],
            ['users', 'Users'],
            ['disputes', `Disputes (${kpis?.openDisputesCount ?? 0})`],
          ] as const
        ).map(([key, label]) => (
          <Pressable
            key={key}
            onPress={() => setTab(key)}
            style={[styles.tabPill, tab === key && styles.tabPillActive]}
          >
            <Text style={styles.tabText}>{label}</Text>
          </Pressable>
        ))}
      </ScrollView>

      {loading ? (
        <ActivityIndicator size="large" color={colors.emerald} style={{ marginVertical: 28 }} />
      ) : tab === 'overview' ? (
        <>
          {kpis && (
            <View style={styles.kpiGrid}>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Gross Volume (GMV)</Text>
                <Text style={styles.kpiVal}>
                  {formatMoney(kpis.grossVolumeMinor, 'INR', { compact: true })}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Platform Revenue</Text>
                <Text style={[styles.kpiVal, { color: colors.cyan }]}>
                  {formatMoney(kpis.platformRevenueMinor, 'INR', { compact: true })}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Active / Paid Classes</Text>
                <Text style={styles.kpiVal}>
                  {kpis.activeBookingsCount} / {kpis.paidBookingsCount}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Students / Tutors</Text>
                <Text style={styles.kpiVal}>
                  {kpis.totalStudents} / {kpis.totalTeachers}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Pending KYC</Text>
                <Text style={[styles.kpiVal, { color: colors.amber }]}>
                  {kpis.pendingKycCount}
                </Text>
              </View>
              <View style={styles.kpiCard}>
                <Text style={styles.kpiLabel}>Pending Payouts / Disputes</Text>
                <Text style={[styles.kpiVal, { color: colors.rose }]}>
                  {kpis.pendingPayoutsCount} / {kpis.openDisputesCount}
                </Text>
              </View>
            </View>
          )}

          {analytics && (
            <View style={styles.card}>
              <Text style={styles.title}>7-Day Booking & Revenue Pulse</Text>
              <Text style={styles.sub}>
                Online: {analytics.modeBreakdown.ONLINE} • Home Tuition:{' '}
                {analytics.modeBreakdown.IN_PERSON}
              </Text>
              {(() => {
                const maxVol = Math.max(
                  1,
                  ...analytics.daily.map((d) => d.grossVolumeMinor),
                );
                return analytics.daily.map((d) => {
                  const pct = Math.max(
                    4,
                    Math.round((d.grossVolumeMinor / maxVol) * 100),
                  );
                  return (
                    <View key={d.date} style={{ gap: 3 }}>
                      <View style={styles.rowBetween}>
                        <Text style={styles.sub}>
                          {d.label} ({d.bookingsCount} classes)
                        </Text>
                        <Text style={styles.code}>
                          {formatMoney(d.grossVolumeMinor, 'INR', { compact: true })}
                        </Text>
                      </View>
                      <View style={styles.barTrack}>
                        <View style={[styles.barFill, { width: `${pct}%` }]} />
                      </View>
                    </View>
                  );
                });
              })()}
              {analytics.topSubjects.length > 0 && (
                <>
                  <Text style={[styles.section, { marginTop: 6 }]}>Top Subjects</Text>
                  {analytics.topSubjects.slice(0, 5).map((s) => (
                    <View key={s.subjectId} style={styles.rowBetween}>
                      <Text style={styles.sub}>{s.name}</Text>
                      <Text style={styles.code}>
                        {s.bookingsCount} •{' '}
                        {formatMoney(s.grossVolumeMinor, 'INR', { compact: true })}
                      </Text>
                    </View>
                  ))}
                </>
              )}
            </View>
          )}

          <Text style={styles.section}>Recent Bookings</Text>
          {recentBookings.map((b) => (
            <View key={b.id} style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.code}>{b.bookingCode}</Text>
                <StatusBadge label={b.status} />
              </View>
              <Text style={styles.title}>{b.subject.name}</Text>
              <Text style={styles.sub}>
                {b.student.user.name} → {b.teacher.user.name} •{' '}
                {formatBookingDateTime(b.startTime)}
              </Text>
              <Text style={styles.valAmber}>
                {formatMoney(b.totalPaidMinor, b.currency, { compact: true })}
              </Text>
            </View>
          ))}
        </>
      ) : tab === 'kyc' ? (
        <>
          <View style={styles.row}>
            {(['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'ALL'] as const).map((f) => (
              <Pressable
                key={f}
                onPress={() => setKycFilter(f)}
                style={[styles.chip, kycFilter === f && styles.tabPillActive]}
              >
                <Text style={styles.chipText}>{f.replace('_REVIEW', '')}</Text>
              </Pressable>
            ))}
          </View>

          {kycList.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.sub}>No KYC applications in this queue.</Text>
            </View>
          ) : (
            kycList.map((t) => (
              <View key={t.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>{t.user.name}</Text>
                  <StatusBadge label={t.kycStatus} />
                </View>
                <Text style={styles.sub}>
                  {t.user.email} • {t.city} •{' '}
                  {formatMoney(t.hourlyRateMinor, t.currency, { compact: true })}/hr
                </Text>
                <Text style={styles.sub}>{t.headline}</Text>
                <Text style={styles.sub}>
                  Subjects: {t.subjects.map((s) => s.subject.name).join(', ') || 'None'} •
                  Docs: {t.documents.length}
                </Text>

                <View style={styles.rowBetween}>
                  <Text style={styles.sub}>Mark Featured Teacher</Text>
                  <Switch
                    value={kycFeaturedMap[t.id] ?? t.isFeatured}
                    onValueChange={(val) =>
                      setKycFeaturedMap((prev) => ({ ...prev, [t.id]: val }))
                    }
                    trackColor={{ false: colors.surfaceAlt, true: colors.emerald }}
                  />
                </View>

                <TextInput
                  style={styles.input}
                  placeholder="Reviewer notes (required for rejection)"
                  placeholderTextColor={colors.textDim}
                  value={kycNotesMap[t.id] ?? ''}
                  onChangeText={(txt) =>
                    setKycNotesMap((prev) => ({ ...prev, [t.id]: txt }))
                  }
                />

                <View style={styles.row}>
                  <Pressable
                    style={[styles.btn, { flex: 1 }]}
                    onPress={() => void handleKycDecision(t, 'APPROVED')}
                  >
                    <Text style={styles.btnText}>Approve KYC</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.btnDanger, { flex: 1 }]}
                    onPress={() => void handleKycDecision(t, 'REJECTED')}
                  >
                    <Text style={styles.btnDangerText}>Reject KYC</Text>
                  </Pressable>
                </View>
              </View>
            ))
          )}
        </>
      ) : tab === 'payouts' ? (
        <>
          <View style={styles.row}>
            {(['PENDING', 'ALL'] as const).map((f) => (
              <Pressable
                key={f}
                onPress={() => setPayoutFilter(f)}
                style={[styles.chip, payoutFilter === f && styles.tabPillActive]}
              >
                <Text style={styles.chipText}>{f}</Text>
              </Pressable>
            ))}
          </View>

          {visiblePayouts.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.sub}>No payout requests matching filter.</Text>
            </View>
          ) : (
            visiblePayouts.map((p) => (
              <View key={p.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>{p.teacher.user.name}</Text>
                  <StatusBadge label={p.status} />
                </View>
                <Text style={styles.valAmber}>
                  {formatMoney(p.amountMinor, p.currency, { compact: true })} •{' '}
                  {p.destinationType}
                </Text>
                <Text style={styles.sub}>Destination: {p.destinationAccount}</Text>
                {p.referenceId && (
                  <Text style={styles.code}>Ref: {p.referenceId}</Text>
                )}
                {p.adminNotes && (
                  <Text style={styles.sub}>Notes: {p.adminNotes}</Text>
                )}

                {['PENDING', 'APPROVED'].includes(p.status) && (
                  <View style={styles.row}>
                    {p.status === 'PENDING' && (
                      <Pressable
                        style={[styles.secondaryBtn, { flex: 1 }]}
                        onPress={() => {
                          setPayoutActionTarget({ payout: p, decision: 'APPROVED' });
                          setPayoutRefInput('');
                          setPayoutNotesInput('');
                        }}
                      >
                        <Text style={styles.secondaryBtnText}>Approve</Text>
                      </Pressable>
                    )}
                    <Pressable
                      style={[styles.btn, { flex: 1 }]}
                      onPress={() => {
                        setPayoutActionTarget({ payout: p, decision: 'PAID' });
                        setPayoutRefInput(`UTR-${Date.now()}`);
                        setPayoutNotesInput('');
                      }}
                    >
                      <Text style={styles.btnText}>Mark Paid</Text>
                    </Pressable>
                    <Pressable
                      style={[styles.btnDanger, { flex: 1 }]}
                      onPress={() => {
                        setPayoutActionTarget({ payout: p, decision: 'REJECTED' });
                        setPayoutRefInput('');
                        setPayoutNotesInput('');
                      }}
                    >
                      <Text style={styles.btnDangerText}>Reject</Text>
                    </Pressable>
                  </View>
                )}
              </View>
            ))
          )}
        </>
      ) : tab === 'users' ? (
        <>
          <TextInput
            style={styles.input}
            placeholder="Search user name or email..."
            placeholderTextColor={colors.textDim}
            value={userSearch}
            onChangeText={setUserSearch}
          />
          <View style={styles.row}>
            {(['ALL', 'STUDENT', 'TEACHER', 'ADMIN'] as const).map((r) => (
              <Pressable
                key={r}
                onPress={() => setUserRoleFilter(r)}
                style={[styles.chip, userRoleFilter === r && styles.tabPillActive]}
              >
                <Text style={styles.chipText}>{r}</Text>
              </Pressable>
            ))}
          </View>

          {users.map((u) => {
            const isSelf = u.id === currentUser?.id;
            return (
              <View key={u.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.title}>{u.name}</Text>
                  <StatusBadge label={u.status} />
                </View>
                <Text style={styles.sub}>
                  {u.email} • {u.role} • {u.totpEnabled ? '2FA ON' : '2FA OFF'}
                </Text>
                {u.wallet && (
                  <Text style={styles.code}>
                    Wallet: {formatMoney(u.wallet.availableMinor, u.wallet.currency, { compact: true })} •
                    Escrow: {formatMoney(u.wallet.pendingEscrowMinor, u.wallet.currency, { compact: true })}
                  </Text>
                )}
                <View style={styles.row}>
                  <Pressable
                    style={[
                      u.status === 'ACTIVE' ? styles.btnDanger : styles.btn,
                      { flex: 1 },
                      isSelf && { opacity: 0.4 },
                    ]}
                    disabled={isSelf}
                    onPress={() => setStatusToggleTarget(u)}
                  >
                    <Text
                      style={
                        u.status === 'ACTIVE' ? styles.btnDangerText : styles.btnText
                      }
                    >
                      {isSelf
                        ? 'Current Admin'
                        : u.status === 'ACTIVE'
                          ? 'Suspend User'
                          : 'Activate User'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.secondaryBtn, { flex: 1 }]}
                    onPress={() => void handleRevokeUserSessions(u)}
                  >
                    <Text style={styles.secondaryBtnText}>Revoke Sessions</Text>
                  </Pressable>
                </View>
              </View>
            );
          })}
        </>
      ) : (
        <>
          <View style={styles.row}>
            {(['OPEN', 'ALL'] as const).map((f) => (
              <Pressable
                key={f}
                onPress={() => setDisputeFilter(f)}
                style={[styles.chip, disputeFilter === f && styles.tabPillActive]}
              >
                <Text style={styles.chipText}>{f}</Text>
              </Pressable>
            ))}
          </View>

          {visibleDisputes.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.sub}>No disputes in this queue.</Text>
            </View>
          ) : (
            visibleDisputes.map((d) => (
              <View key={d.id} style={styles.card}>
                <View style={styles.rowBetween}>
                  <Text style={styles.code}>{d.booking.bookingCode}</Text>
                  <StatusBadge label={d.status} />
                </View>
                <Text style={styles.title}>
                  {d.booking.subject.name} •{' '}
                  {formatMoney(d.booking.totalPaidMinor, d.booking.currency, {
                    compact: true,
                  })}
                </Text>
                <Text style={styles.sub}>
                  {d.booking.student.user.name} vs {d.booking.teacher.user.name} (Opened by{' '}
                  {d.openedBy.role})
                </Text>
                <Text style={styles.disputeReason}>Reason: {d.reason}</Text>

                {d.booking.mode === 'IN_PERSON' && (
                  <Text style={styles.sub}>
                    OTPs:{' '}
                    {d.booking.otps
                      .map((o) => `${o.otpType}:${o.verifiedAt ? '✓' : '✗'}`)
                      .join(' • ')}
                  </Text>
                )}

                {d.resolutionNotes && (
                  <Text style={styles.code}>Resolution: {d.resolutionNotes}</Text>
                )}

                {['OPEN', 'UNDER_REVIEW'].includes(d.status) && (
                  <Pressable
                    style={styles.btnAmber}
                    onPress={() => {
                      setResolveTarget(d);
                      setResolution('RESOLVED_SPLIT');
                      setSplitRefundMajor(
                        String(Math.round(d.booking.totalPaidMinor / 200)),
                      );
                      setResolutionNotes('');
                    }}
                  >
                    <Text style={styles.btnDarkText}>Resolve Dispute</Text>
                  </Pressable>
                )}
              </View>
            ))
          )}
        </>
      )}

      {/* Payout Decision Modal */}
      <Modal
        visible={Boolean(payoutActionTarget)}
        transparent
        animationType="fade"
        onRequestClose={() => setPayoutActionTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              {payoutActionTarget?.decision === 'PAID'
                ? 'Confirm Payout Settlement'
                : 'Reject Payout Request'}
            </Text>
            <Text style={styles.sub}>
              {payoutActionTarget?.payout.teacher.user.name} •{' '}
              {payoutActionTarget
                ? formatMoney(
                    payoutActionTarget.payout.amountMinor,
                    payoutActionTarget.payout.currency,
                    { compact: true },
                  )
                : ''}
            </Text>
            {payoutActionTarget?.decision === 'PAID' && (
              <TextInput
                style={styles.input}
                placeholder="UTR / Reference ID"
                placeholderTextColor={colors.textDim}
                value={payoutRefInput}
                onChangeText={setPayoutRefInput}
              />
            )}
            <TextInput
              style={styles.input}
              placeholder={
                payoutActionTarget?.decision === 'REJECTED'
                  ? 'Rejection reason (required)'
                  : 'Admin notes (optional)'
              }
              placeholderTextColor={colors.textDim}
              value={payoutNotesInput}
              onChangeText={setPayoutNotesInput}
            />
            <View style={styles.row}>
              <Pressable
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => setPayoutActionTarget(null)}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[
                  payoutActionTarget?.decision === 'REJECTED'
                    ? styles.btnDanger
                    : styles.btn,
                  { flex: 1 },
                ]}
                onPress={() => void handlePayoutDecision()}
                disabled={payoutBusy}
              >
                <Text
                  style={
                    payoutActionTarget?.decision === 'REJECTED'
                      ? styles.btnDangerText
                      : styles.btnText
                  }
                >
                  {payoutBusy ? 'Saving...' : `Confirm ${payoutActionTarget?.decision}`}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      {/* Dispute Resolution Modal */}
      <Modal
        visible={Boolean(resolveTarget)}
        transparent
        animationType="slide"
        onRequestClose={() => setResolveTarget(null)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.modalTitle}>
              Resolve Dispute • {resolveTarget?.booking.bookingCode}
            </Text>
            <Text style={styles.sub}>
              Escrow Amount:{' '}
              {resolveTarget
                ? formatMoney(
                    resolveTarget.booking.totalPaidMinor,
                    resolveTarget.booking.currency,
                    { compact: true },
                  )
                : ''}
            </Text>

            <View style={styles.row}>
              {(
                [
                  ['RESOLVED_REFUND', 'Full Refund'],
                  ['RESOLVED_SPLIT', 'Split'],
                  ['RESOLVED_RELEASE', 'Release Tutor'],
                ] as const
              ).map(([val, label]) => (
                <Pressable
                  key={val}
                  onPress={() => setResolution(val)}
                  style={[styles.chip, resolution === val && styles.tabPillActive]}
                >
                  <Text style={styles.chipText}>{label}</Text>
                </Pressable>
              ))}
            </View>

            {resolution === 'RESOLVED_SPLIT' && (
              <TextInput
                style={styles.input}
                keyboardType="numeric"
                placeholder="Student refund (major units)"
                placeholderTextColor={colors.textDim}
                value={splitRefundMajor}
                onChangeText={setSplitRefundMajor}
              />
            )}

            <TextInput
              style={[styles.input, { minHeight: 80, textAlignVertical: 'top' }]}
              multiline
              placeholder="Resolution notes (min 5 chars)"
              placeholderTextColor={colors.textDim}
              value={resolutionNotes}
              onChangeText={setResolutionNotes}
            />

            <View style={styles.row}>
              <Pressable
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => setResolveTarget(null)}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, { flex: 1 }]}
                onPress={() => void handleResolveDispute()}
                disabled={resolveBusy}
              >
                <Text style={styles.btnText}>
                  {resolveBusy ? 'Resolving...' : 'Execute Settlement'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ConfirmModal
        visible={Boolean(statusToggleTarget)}
        title={
          statusToggleTarget?.status === 'ACTIVE'
            ? 'Suspend Account?'
            : 'Reactivate Account?'
        }
        message={`Change status for ${statusToggleTarget?.email} to ${
          statusToggleTarget?.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE'
        }?`}
        confirmLabel={
          statusToggleTarget?.status === 'ACTIVE' ? 'Suspend' : 'Activate'
        }
        danger={statusToggleTarget?.status === 'ACTIVE'}
        busy={statusToggleBusy}
        onCancel={() => setStatusToggleTarget(null)}
        onConfirm={() => void handleToggleUserStatus()}
      />

      <NotificationsModal
        visible={showNotifications}
        onClose={() => setShowNotifications(false)}
        onUnreadChange={setUnreadCount}
      />
    </ScrollView>
  );
}

export default function AdminMobileScreen() {
  return (
    <RoleGuard allowedRoles={['ADMIN']}>
      <AdminCommandContent />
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
  tabPill: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  tabPillActive: { backgroundColor: colors.emerald, borderColor: colors.emerald },
  tabText: { color: '#fff', fontSize: 12, fontWeight: '700' },
  chip: {
    flex: 1,
    paddingVertical: 8,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
  },
  chipText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  kpiGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kpiCard: {
    width: '48%',
    flexGrow: 1,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
    gap: 4,
  },
  kpiLabel: { color: colors.textMuted, fontSize: 11, fontWeight: '600' },
  kpiVal: { color: colors.emerald, fontSize: 17, fontWeight: '800' },
  section: { color: colors.amber, fontSize: 13, fontWeight: '700', marginTop: 4 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    padding: 16,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 8,
  },
  title: { color: '#fff', fontSize: 15, fontWeight: '700', flexShrink: 1 },
  sub: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  code: { color: colors.emerald, fontSize: 12, fontWeight: '700' },
  valAmber: { color: colors.amber, fontSize: 14, fontWeight: '800' },
  disputeReason: { color: '#fca5a5', fontSize: 12, fontWeight: '600' },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 12,
    color: '#fff',
  },
  btn: {
    backgroundColor: colors.emerald,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  btnAmber: {
    backgroundColor: colors.amber,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDarkText: { color: colors.bg, fontWeight: '800', fontSize: 12 },
  btnDanger: {
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: colors.roseBorder,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  btnDangerText: { color: '#fca5a5', fontWeight: '700', fontSize: 12 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 12,
    borderRadius: 10,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.textSecondary, fontWeight: '700', fontSize: 12 },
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
  barTrack: {
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.bg,
    overflow: 'hidden',
  },
  barFill: {
    height: 6,
    borderRadius: 999,
    backgroundColor: colors.emerald,
  },
});
