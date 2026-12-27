import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMobileAuth } from '../src/context/MobileAuthContext';

export default function HomeScreen() {
  const { user, loading, logout } = useMobileAuth();
  const router = useRouter();

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator size="large" color="#10b981" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.badge}>
        <Text style={styles.badgeText}>TUTORPULSE MOBILE • HYBRID TUITION</Text>
      </View>

      <Text style={styles.title}>Book Part-Time Tutors by the Hour.</Text>
      <Text style={styles.subtitle}>
        Role-isolated Student, Teacher, and Admin portals connected to your unified Fastify + PostgreSQL API with SecureStore JWT rotation.
      </Text>

      {user ? (
        <View style={styles.card}>
          <Text style={styles.cardLabel}>Signed in as {user.role}</Text>
          <Text style={styles.cardTitle}>{user.name}</Text>
          <Text style={styles.cardSub}>{user.email}</Text>

          <Pressable
            style={styles.primaryBtn}
            onPress={() => {
              if (user.role === 'ADMIN') router.push('/(admin)');
              else if (user.role === 'TEACHER') router.push('/(teacher)');
              else router.push('/(student)');
            }}
          >
            <Text style={styles.primaryBtnText}>Open {user.role} Portal</Text>
          </Pressable>

          <Pressable style={styles.secondaryBtn} onPress={logout}>
            <Text style={styles.secondaryBtnText}>Sign Out</Text>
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
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#020617' },
  container: { flex: 1, padding: 24, justifyContent: 'center', backgroundColor: '#020617' },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(16, 185, 129, 0.14)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 16,
  },
  badgeText: { color: '#10b981', fontSize: 11, fontWeight: '700' },
  title: { color: '#f8fafc', fontSize: 30, fontWeight: '800', marginBottom: 12 },
  subtitle: { color: '#94a3b8', fontSize: 14, lineHeight: 20, marginBottom: 28 },
  card: {
    backgroundColor: '#0f172a',
    borderRadius: 20,
    padding: 20,
    borderWidth: 1,
    borderColor: '#1e293b',
    gap: 10,
  },
  cardLabel: { color: '#10b981', fontSize: 11, fontWeight: '700', textTransform: 'uppercase' },
  cardTitle: { color: '#ffffff', fontSize: 20, fontWeight: '800' },
  cardSub: { color: '#94a3b8', fontSize: 13, marginBottom: 6 },
  actions: { gap: 12 },
  primaryBtn: {
    backgroundColor: '#10b981',
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: 'center',
  },
  primaryBtnText: { color: '#ffffff', fontWeight: '700', fontSize: 15 },
  secondaryBtn: {
    borderWidth: 1,
    borderColor: '#334155',
    paddingVertical: 14,
    borderRadius: 14,
    alignItems: 'center',
  },
  secondaryBtnText: { color: '#e2e8f0', fontWeight: '600', fontSize: 14 },
});
