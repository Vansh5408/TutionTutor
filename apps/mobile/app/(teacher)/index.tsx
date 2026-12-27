import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatMoney } from '@tutorpulse/shared';
import { mobileApi } from '../../src/lib/mobile-api';

interface TeacherMobileBooking {
  id: string;
  bookingCode: string;
  mode: 'ONLINE' | 'IN_PERSON';
  status: string;
  durationMinutes: number;
  teacherNetMinor: number;
  currency: 'INR' | 'USD';
  subject: { name: string };
  student: { user: { name: string } };
}

export default function TeacherMobileScreen() {
  const [bookings, setBookings] = useState<TeacherMobileBooking[]>([]);
  const [availableMinor, setAvailableMinor] = useState(0);
  const [escrowMinor, setEscrowMinor] = useState(0);
  const [otpInput, setOtpInput] = useState('');
  const [upiId, setUpiId] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [bRes, eRes] = await Promise.all([
        mobileApi.get<{ bookings: TeacherMobileBooking[] }>('/api/v1/bookings'),
        mobileApi.get<{ wallet: { availableMinor: number; pendingEscrowMinor: number } | null }>(
          '/api/v1/teacher/earnings',
        ),
      ]);
      setBookings(bRes.bookings);
      setAvailableMinor(eRes.wallet?.availableMinor ?? 0);
      setEscrowMinor(eRes.wallet?.pendingEscrowMinor ?? 0);
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const verifyOtp = async (bookingId: string, otpType: 'START' | 'END') => {
    try {
      const res = await mobileApi.post<{ message: string }>(
        `/api/v1/bookings/${bookingId}/verify-otp`,
        { otpType, code: otpInput.trim() },
      );
      Alert.alert('Verified', res.message);
      setOtpInput('');
      void loadData();
    } catch (err) {
      Alert.alert('OTP Error', err instanceof Error ? err.message : 'Invalid code');
    }
  };

  const requestPayout = async () => {
    if (!upiId.trim()) return;
    try {
      await mobileApi.post('/api/v1/teacher/payouts', {
        amountMinor: Math.min(availableMinor, 50000),
        destinationType: 'UPI',
        destinationAccount: upiId.trim(),
      });
      Alert.alert('Requested', 'Payout request sent for Admin approval.');
      setUpiId('');
      void loadData();
    } catch (err) {
      Alert.alert('Payout Error', err instanceof Error ? err.message : 'Insufficient balance');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.row}>
        <View style={styles.statCard}>
          <Text style={styles.label}>Available</Text>
          <Text style={styles.val}>{formatMoney(availableMinor, 'INR', { compact: true })}</Text>
        </View>
        <View style={styles.statCard}>
          <Text style={styles.label}>In Escrow</Text>
          <Text style={[styles.val, { color: '#f59e0b' }]}>
            {formatMoney(escrowMinor, 'INR', { compact: true })}
          </Text>
        </View>
      </View>

      <View style={styles.card}>
        <Text style={styles.title}>Quick UPI Payout Request</Text>
        <TextInput
          style={styles.input}
          placeholder="UPI ID (e.g., teacher@okaxis)"
          placeholderTextColor="#64748b"
          value={upiId}
          onChangeText={setUpiId}
        />
        <Pressable style={styles.btn} onPress={requestPayout}>
          <Text style={styles.btnText}>Withdraw Available Balance</Text>
        </Pressable>
      </View>

      <TextInput
        style={styles.input}
        placeholder="Enter 6-digit Student OTP for Home Visit"
        placeholderTextColor="#64748b"
        keyboardType="number-pad"
        maxLength={6}
        value={otpInput}
        onChangeText={setOtpInput}
      />

      {bookings.map((b) => (
        <View key={b.id} style={styles.card}>
          <Text style={styles.code}>{b.bookingCode} • {b.status}</Text>
          <Text style={styles.title}>{b.subject.name} • {b.student.user.name}</Text>
          <Text style={styles.sub}>{b.durationMinutes}m • {b.mode}</Text>
          {b.mode === 'IN_PERSON' && ['CONFIRMED', 'IN_PROGRESS'].includes(b.status) && (
            <View style={styles.row}>
              <Pressable style={styles.btnAmber} onPress={() => verifyOtp(b.id, 'START')}>
                <Text style={styles.btnDarkText}>Verify Start OTP</Text>
              </Pressable>
              <Pressable style={styles.btn} onPress={() => verifyOtp(b.id, 'END')}>
                <Text style={styles.btnText}>Verify End OTP</Text>
              </Pressable>
            </View>
          )}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#020617', gap: 12 },
  row: { flexDirection: 'row', gap: 10 },
  statCard: { flex: 1, backgroundColor: '#0f172a', borderRadius: 14, padding: 14, borderWidth: 1, borderColor: '#1e293b' },
  label: { color: '#94a3b8', fontSize: 12 },
  val: { color: '#10b981', fontSize: 20, fontWeight: '800', marginTop: 4 },
  card: { backgroundColor: '#0f172a', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#1e293b', gap: 8 },
  code: { color: '#10b981', fontSize: 12, fontWeight: '700' },
  title: { color: '#fff', fontSize: 16, fontWeight: '700' },
  sub: { color: '#94a3b8', fontSize: 13 },
  input: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 12, padding: 12, color: '#fff' },
  btn: { flex: 1, backgroundColor: '#10b981', padding: 12, borderRadius: 10, alignItems: 'center' },
  btnAmber: { flex: 1, backgroundColor: '#f59e0b', padding: 12, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  btnDarkText: { color: '#020617', fontWeight: '700', fontSize: 12 },
});
