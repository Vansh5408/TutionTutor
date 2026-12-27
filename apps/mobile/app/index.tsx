import React, { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../src/context/MobileAuthContext';
import { ConfirmModal, StatusBadge } from '../src/components/ui';
import { MOBILE_API_BASE_URL } from '../src/lib/mobile-api';
import { colors, radius } from '../src/theme/tokens';

export default function HomeScreen() {
  const { user, loading, logout } = useMobileAuth();
  const router = useRouter();
  const [confirmSignOut, setConfirmSignOut] = useState(false);
  const [busy, setBusy] = useState(false);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color={colors.emerald} />
        <Text style={styles.loadingText}>Restoring TutorPulse session...</Text>
      </View>
    );
  }

  const openPortal = () => {
    if (!user) return;
    if (user.role === 'ADMIN') router.push('/(admin)');
    else if (user.role === 'TEACHER') router.push('/(teacher)');
    else router.push('/(student)');
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>TUTORPULSE MOBILE • HYBRID TUITION</Text>
      </View>

      <Text style={styles.title}>Book Part-Time Tutors by the Hour.</Text>
      <Text style={styles.subtitle}>
        Role-isolated Student, Teacher, and Admin portals connected to your unified Fastify + PostgreSQL API with SecureStore JWT rotation and 2FA security.
      </Text>

      {user ? (
        <View style={styles.card}>
          <View style={styles.cardTopRow}>
            <StatusBadge label={`Signed in • ${user.role}`} tone="emerald" />
            <StatusBadge
              label={user.totpEnabled ? '2FA ON' : '2FA OFF'}
              tone={user.totpEnabled ? 'cyan' : 'slate'}
            />
          </View>
          <Text style={styles.cardTitle}>{user.name}</Text>
          <Text style={styles.cardSub}>{user.email}</Text>

          <Pressable style={styles.primaryBtn} onPress={openPortal}>
            <Text style={styles.primaryBtnText}>Open {user.role} Portal</Text>
          </Pressable>

          <Pressable style={styles.secondaryBtn} onPress={() => router.push('/security')}>
            <Text style={styles.secondaryBtnText}>Security, 2FA & Active Devices</Text>
          </Pressable>

          <Pressable
            style={[styles.secondaryBtn, styles.dangerBtn]}
            onPress={() => setConfirmSignOut(true)}
          >
            <Text style={[styles.secondaryBtnText, { color: '#fca5a5' }]}>Sign Out</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.actions}>
          <Pressable
            style={styles.primaryBtn}
            onPress={() => router.push('/(auth)/login')}
          >
            <Text style={styles.primaryBtnText}>Sign In (Student / Teacher / Admin)</Text>
          </Pressable>
          <Pressable
            style={styles.secondaryBtn}
            onPress={() => router.push('/(auth)/register')}
          >
            <Text style={styles.secondaryBtnText}>Create Account</Text>
          </Pressable>
        </View>
      )}

      <Text style={styles.apiFoot}>API Endpoint: {MOBILE_API_BASE_URL}</Text>

      <ConfirmModal
        visible={confirmSignOut}
        title="Sign Out"
        message="Clear session tokens from this device?"
        confirmLabel="Sign Out"
        danger
        busy={busy}
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={async () => {
          setBusy(true);
          try {
            await logout();
            setConfirmSignOut(false);
          } finally {
            setBusy(false);
          }
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.bg,
    gap: 10,
  },
  loadingText: { color: colors.textMuted, fontSize: 13 },
  container: {
    flexGrow: 1,
    padding: 24,
    justifyContent: 'center',
    backgroundColor: colors.bg,
  },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: colors.emeraldSoft,
    borderWidth: 1,
    borderColor: colors.emeraldBorder,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radius.pill,
    marginBottom: 16,
  },
  badgeText: { color: colors.emerald, fontSize: 11, fontWeight: '700' },
  title: { color: colors.text, fontSize: 30, fontWeight: '800', marginBottom: 12 },
  subtitle: { color: colors.textMuted, fontSize: 14, lineHeight: 20, marginBottom: 28 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    padding: 20,
    borderWidth: 1,
    borderColor: colors.border,
    gap: 10,
  },
  cardTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  cardTitle: { color: '#ffffff', fontSize: 20, fontWeight: '800', marginTop: 4 },
  cardSub: { color: colors.textMuted, fontSize: 13, marginBottom: 6 },
  actions: { gap: 12 },
  primaryBtn: {
    backgroundColor: colors.emerald,
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: colors.borderStrong,
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  dangerBtn: {
    borderColor: colors.roseBorder,
    backgroundColor: colors.roseSoft,
  },
  secondaryBtnText: { color: colors.textSecondary, fontWeight: '600', fontSize: 14 },
  apiFoot: {
    color: colors.textDim,
    fontSize: 11,
    textAlign: 'center',
    marginTop: 24,
  },
});
