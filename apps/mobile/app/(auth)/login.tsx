import React, { useEffect, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ApiError } from '@tutorpulse/shared';
import { useMobileAuth } from '../../src/context/MobileAuthContext';
import { FeedbackBanner } from '../../src/components/ui';
import { getErrorMessage } from '../../src/lib/mobile-api';
import { colors, radius } from '../../src/theme/tokens';

export default function MobileLoginScreen() {
  const { user, loading, login } = useMobileAuth();
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();

  const [email, setEmail] = useState(typeof params.email === 'string' ? params.email : '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [needsTotp, setNeedsTotp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      if (user.role === 'ADMIN') router.replace('/(admin)');
      else if (user.role === 'TEACHER') router.replace('/(teacher)');
      else router.replace('/(student)');
    }
  }, [loading, user, router]);

  const handleLogin = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }
    if (needsTotp && !/^\d{6}$/.test(totpCode.trim())) {
      setError('Enter your 6-digit 2FA authenticator code.');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const signedIn = await login(
        cleanEmail,
        password,
        totpCode.trim() ? totpCode.trim() : undefined,
      );
      if (signedIn.role === 'ADMIN') router.replace('/(admin)');
      else if (signedIn.role === 'TEACHER') router.replace('/(teacher)');
      else router.replace('/(student)');
    } catch (err) {
      if (err instanceof ApiError && (err.code === 'TOTP_REQUIRED' || err.code === 'INVALID_TOTP')) {
        setNeedsTotp(true);
      }
      setError(getErrorMessage(err, 'Invalid credentials.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Text style={styles.heading}>Sign In to TutorPulse</Text>
        <Text style={styles.sub}>
          Tokens are stored inside hardware-encrypted SecureStore with automatic rotation.
        </Text>

        {error && (
          <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />
        )}

        <TextInput
          style={styles.input}
          placeholder="Email address"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />

        <View style={styles.passwordWrap}>
          <TextInput
            style={[styles.input, { flex: 1, borderWidth: 0 }]}
            placeholder="Password"
            placeholderTextColor={colors.textDim}
            secureTextEntry={!showPassword}
            value={password}
            onChangeText={setPassword}
          />
          <Pressable onPress={() => setShowPassword((v) => !v)} style={styles.eyeBtn}>
            <Text style={styles.eyeText}>{showPassword ? 'Hide' : 'Show'}</Text>
          </Pressable>
        </View>

        <TextInput
          style={[
            styles.input,
            needsTotp && { borderColor: colors.amber, backgroundColor: 'rgba(245, 158, 11, 0.08)' },
          ]}
          placeholder={
            needsTotp
              ? 'Enter required 6-digit 2FA Code'
              : '2FA Code (optional, if enabled)'
          }
          placeholderTextColor={needsTotp ? '#fbbf24' : colors.textDim}
          keyboardType="number-pad"
          maxLength={6}
          value={totpCode}
          onChangeText={setTotpCode}
        />

        <Pressable
          style={[styles.btn, busy && { opacity: 0.65 }]}
          onPress={handleLogin}
          disabled={busy}
        >
          <Text style={styles.btnText}>{busy ? 'Signing in...' : 'Sign In'}</Text>
        </Pressable>

        <Pressable style={styles.linkBtn} onPress={() => router.replace('/(auth)/register')}>
          <Text style={styles.linkText}>New to TutorPulse? Create an account →</Text>
        </Pressable>

        <View style={styles.demoBox}>
          <Text style={styles.demoTitle}>Quick Fill Seeded Demo Accounts</Text>
          {[
            { label: 'Student Demo', e: 'student@tutorpulse.local', p: 'Student@123456' },
            { label: 'Teacher Demo (Approved)', e: 'ananya.math@tutorpulse.local', p: 'Teacher@123456' },
            { label: 'Teacher Demo (Pending KYC)', e: 'pending.teacher@tutorpulse.local', p: 'Teacher@123456' },
            { label: 'Super Admin', e: 'admin@tutorpulse.local', p: 'Admin@123456' },
          ].map((d) => (
            <Pressable
              key={d.e}
              style={styles.demoPill}
              onPress={() => {
                setEmail(d.e);
                setPassword(d.p);
                setError(null);
              }}
            >
              <Text style={styles.demoPillText}>
                {d.label}: {d.e}
              </Text>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, backgroundColor: colors.bg, gap: 14 },
  heading: { color: '#fff', fontSize: 24, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 13, marginBottom: 4 },
  input: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    padding: 14,
    color: '#fff',
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
  },
  eyeBtn: { paddingHorizontal: 14, paddingVertical: 12 },
  eyeText: { color: colors.emerald, fontWeight: '700', fontSize: 12 },
  btn: {
    backgroundColor: colors.emerald,
    paddingVertical: 15,
    borderRadius: radius.md,
    alignItems: 'center',
    marginTop: 4,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  linkBtn: { alignItems: 'center', paddingVertical: 6 },
  linkText: { color: colors.cyan, fontSize: 13, fontWeight: '600' },
  demoBox: { marginTop: 12, gap: 8 },
  demoTitle: { color: colors.textMuted, fontSize: 12, fontWeight: '700' },
  demoPill: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    borderRadius: 10,
    padding: 12,
  },
  demoPillText: { color: '#34d399', fontSize: 12, fontWeight: '600' },
});
