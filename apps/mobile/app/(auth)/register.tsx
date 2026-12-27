import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { mobileApi } from '../../src/lib/mobile-api';

export default function MobileRegisterScreen() {
  const router = useRouter();
  const [role, setRole] = useState<'STUDENT' | 'TEACHER'>('STUDENT');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [city, setCity] = useState('Bengaluru');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const handleRegister = async () => {
    setBusy(true);
    try {
      await mobileApi.post('/api/v1/auth/register', {
        name: name.trim(),
        email: email.trim(),
        password,
        role,
        city: city.trim(),
      });
      Alert.alert('Account Created', 'You can now sign in.');
      router.replace('/(auth)/login');
    } catch (err) {
      Alert.alert('Registration Failed', err instanceof Error ? err.message : 'Check inputs.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Join TutorPulse</Text>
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

      <TextInput style={styles.input} placeholder="Full Name" placeholderTextColor="#64748b" value={name} onChangeText={setName} />
      <TextInput style={styles.input} placeholder="Email" placeholderTextColor="#64748b" autoCapitalize="none" value={email} onChangeText={setEmail} />
      <TextInput style={styles.input} placeholder="City" placeholderTextColor="#64748b" value={city} onChangeText={setCity} />
      <TextInput style={styles.input} placeholder="Strong Password (8+ chars, Aa1!)" placeholderTextColor="#64748b" secureTextEntry value={password} onChangeText={setPassword} />

      <Pressable style={styles.btn} onPress={handleRegister} disabled={busy}>
        <Text style={styles.btnText}>{busy ? 'Creating...' : `Register as ${role}`}</Text>
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, backgroundColor: '#020617', gap: 12 },
  heading: { color: '#fff', fontSize: 24, fontWeight: '800', marginBottom: 4 },
  row: { flexDirection: 'row', gap: 10 },
  roleBtn: {
    flex: 1,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#334155',
    alignItems: 'center',
  },
  roleBtnActive: { borderColor: '#10b981', backgroundColor: 'rgba(16, 185, 129, 0.15)' },
  roleText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  input: {
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#1e293b',
    borderRadius: 12,
    padding: 14,
    color: '#fff',
  },
  btn: { backgroundColor: '#10b981', paddingVertical: 15, borderRadius: 12, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 15 },
});
