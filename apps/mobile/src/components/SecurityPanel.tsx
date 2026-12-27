import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { changePasswordSchema, totpConfirmSchema } from '@tutorpulse/shared';
import { useMobileAuth } from '../context/MobileAuthContext';
import { getErrorMessage, mobileApi } from '../lib/mobile-api';
import { colors, radius } from '../theme/tokens';
import { ConfirmModal, FeedbackBanner, StatusBadge } from './ui';

export interface ActiveSessionItem {
  id: string;
  deviceLabel: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
  expiresAt: string;
  revokedAt?: string | null;
  isCurrent?: boolean;
}

export function SecurityPanel() {
  const { user, refreshUser, logoutAll, clearSessionLocally } = useMobileAuth();
  const router = useRouter();

  const [banner, setBanner] = useState<{ type: 'error' | 'success' | 'info'; message: string } | null>(
    null,
  );

  // Password Change State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [passwordBusy, setPasswordBusy] = useState(false);

  // TOTP 2FA State
  const [setupSecret, setSetupSecret] = useState<string | null>(null);
  const [setupUri, setSetupUri] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [confirmDisable2fa, setConfirmDisable2fa] = useState(false);

  // Active Sessions State
  const [sessions, setSessions] = useState<ActiveSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [confirmLogoutAll, setConfirmLogoutAll] = useState(false);
  const [logoutAllBusy, setLogoutAllBusy] = useState(false);

  const loadSessions = useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await mobileApi.get<{ sessions: ActiveSessionItem[] }>('/api/v1/auth/sessions');
      setSessions(res.sessions);
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not load active device sessions.'),
      });
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSessions();
  }, [loadSessions]);

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([refreshUser(), loadSessions()]);
    } finally {
      setRefreshing(false);
    }
  };

  const handleChangePassword = async () => {
    setBanner(null);
    if (newPassword !== confirmNewPassword) {
      setBanner({ type: 'error', message: 'New passwords do not match.' });
      return;
    }

    const parsed = changePasswordSchema.safeParse({ currentPassword, newPassword });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Password does not meet security policy.',
      });
      return;
    }

    setPasswordBusy(true);
    try {
      await mobileApi.post('/api/v1/auth/change-password', parsed.data);
      // Server revokes all refresh tokens on password change; clear local tokens cleanly
      await clearSessionLocally();
      router.replace('/(auth)/login');
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Unable to change password.'),
      });
    } finally {
      setPasswordBusy(false);
    }
  };

  const handleStartTotpSetup = async () => {
    setBanner(null);
    setTotpBusy(true);
    try {
      const res = await mobileApi.post<{ secret: string; otpauthUri: string }>(
        '/api/v1/auth/totp/setup',
        {},
      );
      setSetupSecret(res.secret);
      setSetupUri(res.otpauthUri);
      setTotpCode('');
      setBanner({
        type: 'info',
        message: 'Add the secret key to Google Authenticator or Authy, then verify below.',
      });
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to initialize 2FA setup.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleConfirmTotp = async () => {
    setBanner(null);
    const parsed = totpConfirmSchema.safeParse({ code: totpCode.trim() });
    if (!parsed.success) {
      setBanner({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Enter a valid 6-digit code.',
      });
      return;
    }

    setTotpBusy(true);
    try {
      await mobileApi.post('/api/v1/auth/totp/confirm', parsed.data);
      setSetupSecret(null);
      setSetupUri(null);
      setTotpCode('');
      await refreshUser();
      setBanner({ type: 'success', message: 'Two-factor authentication (TOTP) is now enabled.' });
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Invalid 6-digit verification code.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async () => {
    setTotpBusy(true);
    setBanner(null);
    try {
      await mobileApi.post('/api/v1/auth/totp/disable', {});
      setConfirmDisable2fa(false);
      setSetupSecret(null);
      setSetupUri(null);
      await refreshUser();
      setBanner({ type: 'success', message: 'Two-factor authentication has been disabled.' });
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Could not disable 2FA.'),
      });
    } finally {
      setTotpBusy(false);
    }
  };

  const handleRevokeSession = async (sessionId: string) => {
    setRevokingId(sessionId);
    setBanner(null);
    try {
      await mobileApi.delete(`/api/v1/auth/sessions/${sessionId}`);
      setSessions((prev) =>
        prev.map((s) =>
          s.id === sessionId ? { ...s, revokedAt: new Date().toISOString() } : s,
        ),
      );
      setBanner({ type: 'success', message: 'Device session revoked.' });
    } catch (err) {
      setBanner({
        type: 'error',
        message: getErrorMessage(err, 'Failed to revoke session.'),
      });
    } finally {
      setRevokingId(null);
    }
  };

  const handleLogoutAll = async () => {
    setLogoutAllBusy(true);
    try {
      await logoutAll();
      setConfirmLogoutAll(false);
      router.replace('/(auth)/login');
    } finally {
      setLogoutAllBusy(false);
    }
  };

  return (
    <ScrollView
      contentContainerStyle={styles.container}
      refreshControl={
        <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={colors.emerald} />
      }
      keyboardShouldPersistTaps="handled"
    >
      {banner && (
        <FeedbackBanner
          type={banner.type}
          message={banner.message}
          onDismiss={() => setBanner(null)}
        />
      )}

      {/* TOTP 2FA Section */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>Two-Factor Authentication (TOTP)</Text>
          <StatusBadge
            label={user?.totpEnabled ? 'ENABLED' : 'DISABLED'}
            tone={user?.totpEnabled ? 'emerald' : 'amber'}
          />
        </View>
        <Text style={styles.sub}>
          Protect your wallet, bookings, and account with a 6-digit authenticator app code.
        </Text>

        {user?.totpEnabled ? (
          <Pressable
            style={[styles.btn, styles.dangerBtn]}
            onPress={() => setConfirmDisable2fa(true)}
            disabled={totpBusy}
          >
            <Text style={styles.btnText}>Disable 2FA</Text>
          </Pressable>
        ) : setupSecret ? (
          <View style={styles.totpBox}>
            <Text style={styles.label}>Authenticator Secret (long-press to copy):</Text>
            <Text selectable style={styles.monoBox}>
              {setupSecret}
            </Text>
            {setupUri && (
              <>
                <Text style={styles.label}>otpauth:// URI:</Text>
                <Text selectable style={styles.monoUri}>
                  {setupUri}
                </Text>
              </>
            )}
            <TextInput
              style={styles.input}
              placeholder="Enter 6-digit code from Authenticator"
              placeholderTextColor={colors.textDim}
              keyboardType="number-pad"
              maxLength={6}
              value={totpCode}
              onChangeText={setTotpCode}
            />
            <View style={styles.row}>
              <Pressable
                style={[styles.secondaryBtn, { flex: 1 }]}
                onPress={() => {
                  setSetupSecret(null);
                  setSetupUri(null);
                }}
              >
                <Text style={styles.secondaryBtnText}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.btn, { flex: 2 }]}
                onPress={handleConfirmTotp}
                disabled={totpBusy}
              >
                <Text style={styles.btnText}>
                  {totpBusy ? 'Verifying...' : 'Verify & Enable'}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable style={styles.btn} onPress={handleStartTotpSetup} disabled={totpBusy}>
            <Text style={styles.btnText}>
              {totpBusy ? 'Generating Secret...' : 'Setup TOTP 2FA'}
            </Text>
          </Pressable>
        )}
      </View>

      {/* Change Password Section */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Change Password</Text>
        <Text style={styles.sub}>
          Updating your password rotates all active refresh tokens and requires signing in again.
        </Text>
        <TextInput
          style={styles.input}
          placeholder="Current Password"
          placeholderTextColor={colors.textDim}
          secureTextEntry
          value={currentPassword}
          onChangeText={setCurrentPassword}
        />
        <TextInput
          style={styles.input}
          placeholder="New Password (8+ chars, Aa1!)"
          placeholderTextColor={colors.textDim}
          secureTextEntry
          value={newPassword}
          onChangeText={setNewPassword}
        />
        <TextInput
          style={styles.input}
          placeholder="Confirm New Password"
          placeholderTextColor={colors.textDim}
          secureTextEntry
          value={confirmNewPassword}
          onChangeText={setConfirmNewPassword}
        />
        <Pressable
          style={[styles.btn, passwordBusy && { opacity: 0.65 }]}
          onPress={handleChangePassword}
          disabled={passwordBusy}
        >
          <Text style={styles.btnText}>
            {passwordBusy ? 'Updating...' : 'Update Password'}
          </Text>
        </Pressable>
      </View>

      {/* Active Device Sessions Section */}
      <View style={styles.card}>
        <View style={styles.rowBetween}>
          <Text style={styles.cardTitle}>
            Active Device Sessions ({sessions.filter((s) => !s.revokedAt).length})
          </Text>
          <Pressable style={styles.smallBtn} onPress={() => void loadSessions()}>
            <Text style={styles.smallBtnText}>Refresh</Text>
          </Pressable>
        </View>

        {sessionsLoading && sessions.length === 0 ? (
          <ActivityIndicator color={colors.emerald} style={{ marginVertical: 14 }} />
        ) : sessions.length === 0 ? (
          <Text style={styles.sub}>No active sessions found.</Text>
        ) : (
          sessions.map((s) => {
            const isRevoked = Boolean(s.revokedAt);
            return (
              <View key={s.id} style={[styles.sessionRow, isRevoked && { opacity: 0.55 }]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <View style={styles.row}>
                    <Text style={styles.sessionDevice}>
                      {(s.deviceLabel || 'web').toUpperCase()} Session
                    </Text>
                    <StatusBadge
                      label={isRevoked ? 'REVOKED' : 'ACTIVE'}
                      tone={isRevoked ? 'rose' : 'emerald'}
                    />
                    {s.isCurrent && <StatusBadge label="CURRENT" tone="cyan" />}
                  </View>
                  <Text style={styles.sessionMeta}>
                    IP: {s.ipAddress ?? 'Unknown'} • Created{' '}
                    {new Date(s.createdAt).toLocaleDateString()}
                  </Text>
                  {s.userAgent && (
                    <Text style={styles.sessionUa} numberOfLines={2}>
                      {s.userAgent}
                    </Text>
                  )}
                </View>
                {!isRevoked && (
                  <Pressable
                    style={[styles.revokeBtn, revokingId === s.id && { opacity: 0.5 }]}
                    onPress={() => void handleRevokeSession(s.id)}
                    disabled={revokingId === s.id}
                  >
                    <Text style={styles.revokeText}>
                      {revokingId === s.id ? '...' : 'Revoke'}
                    </Text>
                  </Pressable>
                )}
              </View>
            );
          })
        )}

        <Pressable
          style={[styles.btn, styles.dangerBtn, { marginTop: 4 }]}
          onPress={() => setConfirmLogoutAll(true)}
        >
          <Text style={styles.btnText}>Logout All Devices</Text>
        </Pressable>
      </View>

      <ConfirmModal
        visible={confirmDisable2fa}
        title="Disable Two-Factor Auth?"
        message="Your account will only be protected by your password until you re-enable 2FA."
        confirmLabel="Disable 2FA"
        danger
        busy={totpBusy}
        onCancel={() => setConfirmDisable2fa(false)}
        onConfirm={() => void handleDisableTotp()}
      />

      <ConfirmModal
        visible={confirmLogoutAll}
        title="Logout All Devices?"
        message="This revokes every active mobile and web session immediately, including this device."
        confirmLabel="Logout All"
        danger
        busy={logoutAllBusy}
        onCancel={() => setConfirmLogoutAll(false)}
        onConfirm={() => void handleLogoutAll()}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: colors.bg, gap: 14, paddingBottom: 40 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 16,
    gap: 10,
  },
  rowBetween: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cardTitle: { color: colors.text, fontSize: 16, fontWeight: '800', flexShrink: 1 },
  sub: { color: colors.textMuted, fontSize: 12, lineHeight: 18 },
  label: { color: colors.textSecondary, fontSize: 12, fontWeight: '700' },
  input: {
    backgroundColor: colors.bg,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: radius.md,
    padding: 12,
    color: colors.text,
  },
  btn: {
    backgroundColor: colors.emerald,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  dangerBtn: { backgroundColor: colors.rose },
  btnText: { color: '#ffffff', fontWeight: '700', fontSize: 13 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 12,
    borderRadius: radius.md,
    alignItems: 'center',
  },
  secondaryBtnText: { color: colors.textSecondary, fontWeight: '700', fontSize: 13 },
  totpBox: {
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    padding: 12,
    gap: 8,
  },
  monoBox: {
    color: '#34d399',
    fontWeight: '800',
    fontSize: 15,
    letterSpacing: 1.5,
    backgroundColor: colors.surface,
    padding: 10,
    borderRadius: radius.sm,
  },
  monoUri: {
    color: colors.textMuted,
    fontSize: 11,
    backgroundColor: colors.surface,
    padding: 8,
    borderRadius: radius.sm,
  },
  smallBtn: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.sm,
    backgroundColor: colors.surfaceAlt,
  },
  smallBtnText: { color: colors.textSecondary, fontSize: 11, fontWeight: '700' },
  sessionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.bg,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    padding: 12,
  },
  sessionDevice: { color: colors.text, fontSize: 13, fontWeight: '700' },
  sessionMeta: { color: colors.textMuted, fontSize: 11 },
  sessionUa: { color: colors.textDim, fontSize: 11 },
  revokeBtn: {
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: radius.sm,
    backgroundColor: colors.roseSoft,
    borderWidth: 1,
    borderColor: colors.roseBorder,
  },
  revokeText: { color: '#fca5a5', fontSize: 11, fontWeight: '700' },
});
