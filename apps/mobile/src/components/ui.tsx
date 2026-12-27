import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import type { UserRole } from '@tutorpulse/shared';
import { useMobileAuth } from '../context/MobileAuthContext';
import { getErrorMessage, mobileApi } from '../lib/mobile-api';
import { colors, radius } from '../theme/tokens';

export type BadgeTone = 'emerald' | 'amber' | 'rose' | 'cyan' | 'slate';

export function statusTone(status: string): BadgeTone {
  const s = status.toUpperCase();
  if (
    ['APPROVED', 'ACTIVE', 'CONFIRMED', 'COMPLETED', 'PAID', 'RELEASED_TO_TEACHER', 'RESOLVED_RELEASE'].includes(
      s,
    )
  ) {
    return 'emerald';
  }
  if (
    ['PENDING_PAYMENT', 'PENDING_REVIEW', 'PENDING', 'IN_PROGRESS', 'HELD_IN_ESCROW', 'UNDER_REVIEW', 'RESOLVED_SPLIT'].includes(
      s,
    )
  ) {
    return 'amber';
  }
  if (
    ['REJECTED', 'SUSPENDED', 'BANNED', 'CANCELLED', 'DISPUTED', 'OPEN', 'FAILED'].includes(s)
  ) {
    return 'rose';
  }
  if (['REFUNDED', 'REFUNDED_TO_STUDENT', 'PARTIAL_REFUND', 'RESOLVED_REFUND'].includes(s)) {
    return 'cyan';
  }
  return 'slate';
}

export function StatusBadge({ label, tone }: { label: string; tone?: BadgeTone }) {
  const resolved = tone ?? statusTone(label);
  const palette = {
    emerald: { bg: colors.emeraldSoft, border: colors.emeraldBorder, text: '#34d399' },
    amber: { bg: colors.amberSoft, border: colors.amberBorder, text: '#fbbf24' },
    rose: { bg: colors.roseSoft, border: colors.roseBorder, text: '#fca5a5' },
    cyan: { bg: colors.cyanSoft, border: colors.cyanBorder, text: '#67e8f9' },
    slate: { bg: colors.surfaceAlt, border: colors.borderStrong, text: colors.textSecondary },
  }[resolved];

  return (
    <View
      style={[
        uiStyles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
      ]}
    >
      <Text style={[uiStyles.badgeText, { color: palette.text }]}>
        {label.replace(/_/g, ' ')}
      </Text>
    </View>
  );
}

export function FeedbackBanner({
  type,
  message,
  onDismiss,
}: {
  type: 'error' | 'success' | 'info';
  message: string;
  onDismiss?: () => void;
}) {
  const styleMap = {
    error: { bg: colors.roseSoft, border: colors.roseBorder, text: '#fecaca' },
    success: { bg: colors.emeraldSoft, border: colors.emeraldBorder, text: '#a7f3d0' },
    info: { bg: colors.cyanSoft, border: colors.cyanBorder, text: '#a5f3fc' },
  }[type];

  return (
    <View
      style={[
        uiStyles.banner,
        { backgroundColor: styleMap.bg, borderColor: styleMap.border },
      ]}
    >
      <Text style={[uiStyles.bannerText, { color: styleMap.text }]}>{message}</Text>
      {onDismiss && (
        <Pressable onPress={onDismiss} hitSlop={8}>
          <Text style={[uiStyles.bannerDismiss, { color: styleMap.text }]}>✕</Text>
        </Pressable>
      )}
    </View>
  );
}

export function ConfirmModal({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  busy = false,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <View style={uiStyles.modalBackdrop}>
        <View style={uiStyles.modalCard}>
          <Text style={uiStyles.modalTitle}>{title}</Text>
          <Text style={uiStyles.modalMessage}>{message}</Text>
          <View style={uiStyles.modalRow}>
            <Pressable
              style={uiStyles.modalCancelBtn}
              onPress={onCancel}
              disabled={busy}
            >
              <Text style={uiStyles.modalCancelText}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                uiStyles.modalConfirmBtn,
                danger && { backgroundColor: colors.rose },
                busy && { opacity: 0.6 },
              ]}
              onPress={onConfirm}
              disabled={busy}
            >
              <Text style={uiStyles.modalConfirmText}>
                {busy ? 'Working...' : confirmLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

interface MobileNotification {
  id: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export function NotificationsModal({
  visible,
  onClose,
  onUnreadChange,
}: {
  visible: boolean;
  onClose: () => void;
  onUnreadChange?: (count: number) => void;
}) {
  const [items, setItems] = useState<MobileNotification[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await mobileApi.get<{
        notifications: MobileNotification[];
        unreadCount?: number;
      }>('/api/v1/notifications');
      setItems(res.notifications);
      const count =
        typeof res.unreadCount === 'number'
          ? res.unreadCount
          : res.notifications.filter((n) => !n.isRead).length;
      onUnreadChange?.(count);
    } catch (err) {
      setError(getErrorMessage(err, 'Unable to load notifications.'));
    } finally {
      setLoading(false);
    }
  }, [onUnreadChange]);

  useEffect(() => {
    if (visible) {
      void load();
    }
  }, [visible, load]);

  const markRead = async (id: string) => {
    try {
      await mobileApi.patch(`/api/v1/notifications/${id}/read`, {});
      setItems((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, isRead: true } : n));
        onUnreadChange?.(next.filter((n) => !n.isRead).length);
        return next;
      });
    } catch {
      // ignore
    }
  };

  const markAllRead = async () => {
    try {
      await mobileApi.patch('/api/v1/notifications/read-all', {});
      setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
      onUnreadChange?.(0);
    } catch (err) {
      setError(getErrorMessage(err, 'Failed to mark all read.'));
    }
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={uiStyles.modalBackdrop}>
        <View style={[uiStyles.modalCard, { maxHeight: '82%', width: '100%' }]}>
          <View style={uiStyles.notifHeader}>
            <Text style={uiStyles.modalTitle}>Notifications</Text>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {items.some((n) => !n.isRead) && (
                <Pressable onPress={markAllRead} style={uiStyles.smallPill}>
                  <Text style={uiStyles.smallPillText}>Mark all read</Text>
                </Pressable>
              )}
              <Pressable onPress={onClose} style={uiStyles.smallPill}>
                <Text style={uiStyles.smallPillText}>Close</Text>
              </Pressable>
            </View>
          </View>

          {error && <FeedbackBanner type="error" message={error} />}

          {loading ? (
            <ActivityIndicator color={colors.emerald} style={{ marginVertical: 24 }} />
          ) : items.length === 0 ? (
            <Text style={uiStyles.emptyText}>No notifications yet.</Text>
          ) : (
            <ScrollView style={{ maxHeight: 420 }} contentContainerStyle={{ gap: 8 }}>
              {items.map((item) => (
                <Pressable
                  key={item.id}
                  onPress={() => {
                    if (!item.isRead) void markRead(item.id);
                  }}
                  style={[
                    uiStyles.notifItem,
                    !item.isRead && uiStyles.notifItemUnread,
                  ]}
                >
                  <View style={uiStyles.notifItemTop}>
                    <Text style={uiStyles.notifTitle}>{item.title}</Text>
                    {!item.isRead && <View style={uiStyles.unreadDot} />}
                  </View>
                  <Text style={uiStyles.notifBody}>{item.body}</Text>
                  <Text style={uiStyles.notifTime}>
                    {new Date(item.createdAt).toLocaleString()}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

export function PortalHeader({
  title,
  subtitle,
  unreadCount = 0,
  onOpenNotifications,
}: {
  title: string;
  subtitle?: string;
  unreadCount?: number;
  onOpenNotifications?: () => void;
}) {
  const { user, logout } = useMobileAuth();
  const router = useRouter();
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [busy, setBusy] = useState(false);

  const handleLogout = async () => {
    setBusy(true);
    try {
      await logout();
      setConfirmLogout(false);
      router.replace('/(auth)/login');
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={uiStyles.portalHeader}>
      <View style={{ flex: 1 }}>
        <Text style={uiStyles.portalTitle}>{title}</Text>
        <Text style={uiStyles.portalSub} numberOfLines={1}>
          {subtitle ?? (user ? `${user.name} • ${user.role}` : '')}
        </Text>
      </View>

      <View style={uiStyles.headerActions}>
        {onOpenNotifications && (
          <Pressable
            style={uiStyles.headerBtn}
            onPress={onOpenNotifications}
            accessibilityLabel="Notifications"
          >
            <Text style={uiStyles.headerBtnText}>
              🔔{unreadCount > 0 ? ` ${unreadCount}` : ''}
            </Text>
          </Pressable>
        )}
        <Pressable
          style={uiStyles.headerBtn}
          onPress={() => router.push('/security')}
          accessibilityLabel="Security and 2FA"
        >
          <Text style={uiStyles.headerBtnText}>🛡 2FA</Text>
        </Pressable>
        <Pressable
          style={[uiStyles.headerBtn, uiStyles.headerBtnDanger]}
          onPress={() => setConfirmLogout(true)}
          accessibilityLabel="Sign Out"
        >
          <Text style={[uiStyles.headerBtnText, { color: '#fca5a5' }]}>Sign Out</Text>
        </Pressable>
      </View>

      <ConfirmModal
        visible={confirmLogout}
        title="Sign Out"
        message="End your session on this device?"
        confirmLabel="Sign Out"
        danger
        busy={busy}
        onCancel={() => setConfirmLogout(false)}
        onConfirm={() => void handleLogout()}
      />
    </View>
  );
}

export function RoleGuard({
  allowedRoles,
  children,
}: {
  allowedRoles: UserRole[];
  children: React.ReactNode;
}) {
  const { user, loading, logout } = useMobileAuth();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) {
      router.replace('/(auth)/login');
    }
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <View style={uiStyles.guardCenter}>
        <ActivityIndicator size="large" color={colors.emerald} />
        <Text style={uiStyles.guardSub}>Verifying secure session...</Text>
      </View>
    );
  }

  if (!allowedRoles.includes(user.role)) {
    const portalPath =
      user.role === 'ADMIN'
        ? '/(admin)'
        : user.role === 'TEACHER'
          ? '/(teacher)'
          : '/(student)';

    return (
      <View style={uiStyles.guardCenter}>
        <View style={uiStyles.guardCard}>
          <StatusBadge label="ACCESS RESTRICTED" tone="rose" />
          <Text style={uiStyles.guardTitle}>Wrong Role Portal</Text>
          <Text style={uiStyles.guardSub}>
            You are signed in as {user.role} ({user.email}). This section requires{' '}
            {allowedRoles.join(' / ')}.
          </Text>
          <Pressable
            style={uiStyles.guardPrimaryBtn}
            onPress={() => router.replace(portalPath)}
          >
            <Text style={uiStyles.guardPrimaryText}>Go to {user.role} Portal</Text>
          </Pressable>
          <Pressable
            style={uiStyles.guardSecondaryBtn}
            onPress={async () => {
              await logout();
              router.replace('/(auth)/login');
            }}
          >
            <Text style={uiStyles.guardSecondaryText}>Switch Account</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  return <>{children}</>;
}

const uiStyles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  bannerText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  bannerDismiss: {
    fontSize: 15,
    fontWeight: '800',
    paddingHorizontal: 4,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(2, 6, 23, 0.8)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 18,
    width: '100%',
    maxWidth: 460,
    gap: 12,
  },
  modalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  modalMessage: { color: colors.textSecondary, fontSize: 14, lineHeight: 20 },
  modalRow: { flexDirection: 'row', gap: 10, marginTop: 4 },
  modalCancelBtn: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalCancelText: { color: colors.textSecondary, fontWeight: '700', fontSize: 14 },
  modalConfirmBtn: {
    flex: 1,
    borderRadius: radius.md,
    backgroundColor: colors.emerald,
    paddingVertical: 12,
    alignItems: 'center',
  },
  modalConfirmText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  notifHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  smallPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radius.pill,
    backgroundColor: colors.surfaceAlt,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  smallPillText: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  notifItem: {
    padding: 12,
    borderRadius: radius.md,
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 4,
  },
  notifItemUnread: {
    borderColor: colors.emeraldBorder,
    backgroundColor: 'rgba(16, 185, 129, 0.06)',
  },
  notifItemTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  notifTitle: { color: colors.text, fontSize: 13, fontWeight: '700', flex: 1 },
  unreadDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.emerald,
  },
  notifBody: { color: colors.textMuted, fontSize: 12, lineHeight: 17 },
  notifTime: { color: colors.textDim, fontSize: 11 },
  emptyText: {
    color: colors.textMuted,
    fontSize: 13,
    textAlign: 'center',
    paddingVertical: 20,
  },
  portalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  portalTitle: { color: colors.text, fontSize: 18, fontWeight: '800' },
  portalSub: { color: colors.textMuted, fontSize: 12, marginTop: 2 },
  headerActions: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  headerBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
  },
  headerBtnDanger: {
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  headerBtnText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  guardCenter: {
    flex: 1,
    backgroundColor: colors.bg,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    gap: 12,
  },
  guardCard: {
    width: '100%',
    maxWidth: 420,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 20,
    gap: 12,
  },
  guardTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  guardSub: { color: colors.textMuted, fontSize: 13, lineHeight: 19 },
  guardPrimaryBtn: {
    backgroundColor: colors.emerald,
    paddingVertical: 13,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  guardPrimaryText: { color: '#ffffff', fontWeight: '700', fontSize: 14 },
  guardSecondaryBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  guardSecondaryText: { color: colors.textSecondary, fontWeight: '600', fontSize: 13 },
});
