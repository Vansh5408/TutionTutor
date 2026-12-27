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
import { useRouter } from 'expo-router';
import { CURRENCY_CODES, registerSchema, type CurrencyCode } from '@tutorpulse/shared';
import { useMobileAuth } from '../../src/context/MobileAuthContext';
import { FeedbackBanner } from '../../src/components/ui';
import { getErrorMessage, mobileApi } from '../../src/lib/mobile-api';
import { colors, radius } from '../../src/theme/tokens';

export default function MobileRegisterScreen() {
  const { user, loading } = useMobileAuth();
  const router = useRouter();
  const [role, setRole] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [preferredCurrency, setPreferredCurrency] = useState<CurrencyCode>('INR');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!loading && user) {
      if (user.role === 'ADMIN') router.replace('/(admin)');
      else if (user.role === 'TEACHER') router.replace('/(teacher)');
      else router.replace('/(student)');
    }
  }, [loading, user, router]);

  const passwordChecks = [
    { ok: password.length >= 8, label: '8+ chars' },
    { ok: /[A-Z]/.test(password), label: 'Uppercase' },
    { ok: /[a-z]/.test(password), label: 'Lowercase' },
    { ok: /[0-9]/.test(password), label: 'Number' },
    { ok: /[^A-Za-z0-9]/.test(password), label: 'Special (!@#)' },
  ];

  const handleRegister = async () => {
    setError(null);
    setSuccess(null);

    const payload = {
      name: name.trim(),
      email: email.trim().toLowerCase(),
      password,
      role,
      preferredCurrency,
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(city.trim() ? { city: city.trim() } : {}),
    };

    const parsed = registerSchema.safeParse(payload);
    if (!parsed.success) {
      const firstIssue = parsed.error.issues[0];
      setError(firstIssue?.message ?? 'Please check your registration details.');
      return;
    }

    setBusy(true);
    try {
      await mobileApi.post('/api/v1/auth/register', parsed.data);
      setSuccess('Account created! Redirecting to Sign In...');
      router.replace({
        pathname: '/(auth)/login',
        params: { email: parsed.data.email },
      });
    } catch (err) {
      setError(getErrorMessage(err, 'Registration failed. Check inputs.'));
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
        <Text style={styles.heading}>Join TutorPulse</Text>
        <Text style={styles.sub}>Choose your role and start learning or teaching.</Text>

        {error && (
          <FeedbackBanner type="error" message={error} onDismiss={() => setError(null)} />
        )}
        {success && <FeedbackBanner type="success" message={success} />}

        <View style={styles.row}>
          {(['STUDENT', 'TEACHER'] as const).map((r) => (
            <Pressable
              key={r}
              onPress={() => setRole(r)}
              style={[styles.roleBtn, role === r && styles.roleBtnActive]}
            >
              <Text style={styles.roleText}>{r}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.row}>
          {CURRENCY_CODES.map((c) => (
            <Pressable
              key={c}
              onPress={() => setPreferredCurrency(c)}
              style={[styles.roleBtn, preferredCurrency === c && styles.roleBtnActive]}
            >
              <Text style={styles.roleText}>Currency: {c}</Text>
            </Pressable>
          ))}
        </View>

        <TextInput
          style={styles.input}
          placeholder="Full Name"
          placeholderTextColor={colors.textDim}
          value={name}
          onChangeText={setName}
        />
        <TextInput
          style={styles.input}
          placeholder="Email"
          placeholderTextColor={colors.textDim}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="email-address"
          value={email}
          onChangeText={setEmail}
        />
        <TextInput
          style={styles.input}
          placeholder="Phone (optional, e.g. +91 9876543210)"
          placeholderTextColor={colors.textDim}
          keyboardType="phone-pad"
          value={phone}
          onChangeText={setPhone}
        />
        <TextInput
          style={styles.input}
          placeholder="City"
          placeholderTextColor={colors.textDim}
          value={city}
          onChangeText={setCity}
        />

        <View style={styles.passwordWrap}>
          <TextInput
            style={[styles.input, { flex: 1, borderWidth: 0 }]}
            placeholder="Strong Password (8+ chars, Aa1!)"
            placeholderTextColor={colors.textDim}
            secureTextEntry={!showPassword}
            value={password}
            onChangeText={setPassword}
          />
          <Pressable onPress={() => setShowPassword((v) => !v)} style={styles.eyeBtn}>
            <Text style={styles.eyeText}>{showPassword ? 'Hide' : 'Show'}</Text>
          </Pressable>
        </View>

        <View style={styles.checksRow}>
          {passwordChecks.map((chk) => (
            <View
              key={chk.label}
              style={[styles.checkPill, chk.ok && styles.checkPillOk]}
            >
              <Text style={[styles.checkText, chk.ok && styles.checkTextOk]}>
                {chk.ok ? '✓ ' : '• '}
                {chk.label}
              </Text>
            </View>
          ))}
        </View>

        <Pressable
          style={[styles.btn, busy && { opacity: 0.65 }]}
          onPress={handleRegister}
          disabled={busy}
        >
          <Text style={styles.btnText}>
            {busy ? 'Creating...' : `Register as ${role}`}
          </Text>
        </Pressable>

        <Pressable style={styles.linkBtn} onPress={() => router.replace('/(auth)/login')}>
          <Text style={styles.linkText}>Already have an account? Sign In →</Text>
        </Pressable>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, backgroundColor: colors.bg, gap: 12 },
  heading: { color: '#fff', fontSize: 24, fontWeight: '800' },
  sub: { color: colors.textMuted, fontSize: 13, marginBottom: 4 },
  row: { flexDirection: 'row', gap: 10 },
  roleBtn: {
    flex: 1,
    padding: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    alignItems: 'center',
  },
  roleBtnActive: { borderColor: colors.emerald, backgroundColor: colors.emeraldSoft },
  roleText: { color: '#fff', fontWeight: '700', fontSize: 13 },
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
  checksRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  checkPill: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
  },
  checkPillOk: {
    backgroundColor: colors.emeraldSoft,
    borderColor: colors.emeraldBorder,
  },
  checkText: { color: colors.textDim, fontSize: 11, fontWeight: '600' },
  checkTextOk: { color: '#34d399' },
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
});
