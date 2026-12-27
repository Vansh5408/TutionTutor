import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../../src/context/MobileAuthContext';

export default function MobileLoginScreen() {
  const { login } = useMobileAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [busy, setBusy] = useState(false);

  const handleLogin = async () => {
    setBusy(true);
    try {
      const user = await login(email.trim(), password, totpCode.trim() || undefined);
      if (user.role === 'ADMIN') router.replace('/(admin)');
      else if (user.role === 'TEACHER') router.replace('/(teacher)');
      else router.replace('/(student)');
    } catch (err) {
      Alert.alert('Sign In Failed', err instanceof Error ? err.message : 'Check credentials.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Sign In to TutorPulse</Text>
      <Text style={styles.sub}>Tokens are stored inside hardware-encrypted SecureStore.</Text>

      <TextInput
        style={styles.input}
        placeholder="Email address"
        placeholderTextColor="#64748b"
        autoCapitalize="none"
        keyboardType="email-address"
        value={email}
        onChangeText={setEmail}
      />
      <TextInput
        style={styles.input}
        placeholder="Password"
        placeholderTextColor="#64748b"
        secureTextEntry
        value={password}
        onChangeText={setPassword}
      />
      <TextInput
        style={styles.input}
        placeholder="2FA Code (if enabled)"
        placeholderTextColor="#64748b"
        keyboardType="number-pad"
        maxLength={6}
        value={totpCode}
        onChangeText={setTotpCode}
      />

      <Pressable style={styles.btn} onPress={handleLogin} disabled={busy}>
        <Text style={styles.btnText}>{busy ? 'Signing in...' : 'Sign In'}</Text>
      </Pressable>

      <View style={styles.demoBox}>
        <Text style={styles.demoTitle}>Quick Fill Seeded Accounts</Text>
        {[
          { label: 'Student Demo', e: 'student@tutorpulse.local', p: 'Student@123456' },
          { label: 'Teacher Demo', e: 'ananya.math@tutorpulse.local', p: 'Teacher@123456' },
          { label: 'Super Admin', e: 'admin@tutorpulse.local', p: 'Admin@123456' },
        ].map((d) => (
          <Pressable
            key={d.e}
            style={styles.demoPill}
            onPress={() => {
              setEmail(d.e);
              setPassword(d.p);
            }}
          >
            <Text style={styles.demoPillText}>{d.label}: {d.e}</Text>
          </Pressable>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, backgroundColor: '#020617', gap: 14 },
  heading: { color: '#fff', fontSize: 24, fontWeight: '800' },
  sub: { color: '#94a3b8', fontSize: 13, marginBottom: 8 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 12,
    padding: 14,
    color: '#fff',
  },
  btn: {
    backgroundColor: '#10b981',
    paddingVertical: 15,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 4,
  },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
  demoBox: { marginTop: 18, gap: 8 },
  demoTitle: { color: '#94a3b8', fontSize: 12, fontWeight: '700' },
  demoPill: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    borderRadius: 10,
    padding: 12,
  },
  demoPillText: { color: '#34d399', fontSize: 12, fontWeight: '600' },
});
