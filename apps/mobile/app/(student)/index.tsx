import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { formatMoney } from '@tutorpulse/shared';
import { mobileApi } from '../../src/lib/mobile-api';

interface MobileTeacher {
  id: string;
  headline: string;
  city: string;
  hourlyRateMinor: number;
  currency: 'INR' | 'USD';
  teachingMode: 'ONLINE' | 'IN_PERSON' | 'HYBRID';
  averageRating: number;
  user: { name: string };
  subjects: Array<{ subjectId: string; subject: { name: string } }>;
}

interface MobileBooking {
  id: string;
  bookingCode: string;
  mode: 'ONLINE' | 'IN_PERSON';
  status: string;
  durationMinutes: number;
  totalPaidMinor: number;
  currency: 'INR' | 'USD';
  startTime: string;
  subject: { name: string };
  teacher: { user: { name: string } };
  otps: Array<{ otpType: string; code: string | null; verifiedAt: string | null }>;
}

export default function StudentMobileScreen() {
  const [tab, setTab] = useState<'explore' | 'bookings'>('explore');
  const [teachers, setTeachers] = useState<MobileTeacher[]>([]);
  const [bookings, setBookings] = useState<MobileBooking[]>([]);
  const [walletMinor, setWalletMinor] = useState(0);
  const [searchQ, setSearchQ] = useState('');
  const [selectedTeacher, setSelectedTeacher] = useState<MobileTeacher | null>(null);
  const [duration, setDuration] = useState(60);
  const [mode, setMode] = useState<'ONLINE' | 'IN_PERSON'>('ONLINE');
  const [address, setAddress] = useState('42 Indiranagar');

  const loadData = useCallback(async () => {
    try {
      const [tRes, bRes, wRes] = await Promise.all([
        mobileApi.get<{ teachers: MobileTeacher[] }>(`/api/v1/teachers?q=${encodeURIComponent(searchQ)}`),
        mobileApi.get<{ bookings: MobileBooking[] }>('/api/v1/bookings'),
        mobileApi.get<{ wallet: { availableMinor: number } }>('/api/v1/wallet'),
      ]);
      setTeachers(tRes.teachers);
      setBookings(bRes.bookings);
      setWalletMinor(wRes.wallet.availableMinor);
    } catch {
      // handled gracefully
    }
  }, [searchQ]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const quickBookAndPay = async (teacher: MobileTeacher) => {
    const subjectId = teacher.subjects[0]?.subjectId;
    if (!subjectId) return;

    try {
      const tomorrow = new Date(Date.now() + 26 * 60 * 60 * 1000).toISOString().slice(0, 10);
      const slotRes = await mobileApi.get<{ slots: Array<{ startTime: string }> }>(
        `/api/v1/teachers/${teacher.id}/slots?date=${tomorrow}&duration=${duration}`,
      );
      const startTime = slotRes.slots[0]?.startTime;
      if (!startTime) {
        Alert.alert('No Slots', 'No open slots tomorrow for this duration.');
        return;
      }

      const created = await mobileApi.post<{ booking: { id: string; bookingCode: string } }>(
        '/api/v1/bookings',
        {
          teacherId: teacher.id,
          subjectId,
          startTime,
          durationMinutes: duration,
          mode,
          sessionCount: 1,
          currency: 'INR',
          ...(mode === 'IN_PERSON' ? { addressLine: address, city: teacher.city } : {}),
        },
        { idempotent: true },
      );

      await mobileApi.post(
        `/api/v1/bookings/${created.booking.id}/checkout`,
        {
          provider: 'SANDBOX',
          paymentMethod: 'UPI',
          useWalletBalance: true,
          sandboxOutcome: 'SUCCEED',
        },
        { idempotent: true },
      );

      Alert.alert('Booked!', `${created.booking.bookingCode} confirmed into Escrow.`);
      setSelectedTeacher(null);
      setTab('bookings');
      void loadData();
    } catch (err) {
      Alert.alert('Booking Failed', err instanceof Error ? err.message : 'Error');
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <View style={styles.walletCard}>
        <Text style={styles.walletLabel}>Wallet Balance</Text>
        <Text style={styles.walletAmt}>{formatMoney(walletMinor, 'INR', { compact: true })}</Text>
      </View>

      <View style={styles.tabs}>
        <Pressable onPress={() => setTab('explore')} style={[styles.tab, tab === 'explore' && styles.tabActive]}>
          <Text style={styles.tabText}>Find Tutors</Text>
        </Pressable>
        <Pressable onPress={() => setTab('bookings')} style={[styles.tab, tab === 'bookings' && styles.tabActive]}>
          <Text style={styles.tabText}>My Bookings ({bookings.length})</Text>
        </Pressable>
      </View>

      {tab === 'explore' ? (
        <>
          <TextInput
            style={styles.input}
            placeholder="Search subject, city, or tutor..."
            placeholderTextColor="#64748b"
            value={searchQ}
            onChangeText={setSearchQ}
          />
          {teachers.map((t) => (
            <View key={t.id} style={styles.card}>
              <Text style={styles.cardTitle}>{t.user.name}</Text>
              <Text style={styles.cardSub}>{t.headline}</Text>
              <Text style={styles.price}>
                {formatMoney(t.hourlyRateMinor, t.currency, { compact: true })}/hr • {t.city} • ★ {t.averageRating.toFixed(1)}
              </Text>
              <Pressable style={styles.btn} onPress={() => setSelectedTeacher(t)}>
                <Text style={styles.btnText}>Configure & Book</Text>
              </Pressable>
            </View>
          ))}

          {selectedTeacher && (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Book {selectedTeacher.user.name}</Text>
              <View style={styles.tabs}>
                {[30, 60, 90, 120].map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => setDuration(m)}
                    style={[styles.chip, duration === m && styles.tabActive]}
                  >
                    <Text style={styles.tabText}>{m}m</Text>
                  </Pressable>
                ))}
              </View>
              <View style={styles.tabs}>
                {(['ONLINE', 'IN_PERSON'] as const).map((m) => (
                  <Pressable
                    key={m}
                    onPress={() => setMode(m)}
                    style={[styles.chip, mode === m && styles.tabActive]}
                  >
                    <Text style={styles.tabText}>{m}</Text>
                  </Pressable>
                ))}
              </View>
              {mode === 'IN_PERSON' && (
                <TextInput style={styles.input} value={address} onChangeText={setAddress} placeholder="Home Address" placeholderTextColor="#64748b" />
              )}
              <Pressable style={styles.btn} onPress={() => quickBookAndPay(selectedTeacher)}>
                <Text style={styles.btnText}>Confirm & Pay Next Available Slot</Text>
              </Pressable>
            </View>
          )}
        </>
      ) : (
        bookings.map((b) => (
          <View key={b.id} style={styles.card}>
            <Text style={styles.code}>{b.bookingCode} • {b.status}</Text>
            <Text style={styles.cardTitle}>{b.subject.name} with {b.teacher.user.name}</Text>
            <Text style={styles.cardSub}>{b.durationMinutes} mins • {b.mode}</Text>
            {b.mode === 'IN_PERSON' &&
              b.otps.map((o) => (
                <Text key={o.otpType} style={styles.otpText}>
                  {o.otpType} OTP: {o.code ?? '••••••'} {o.verifiedAt ? '(Verified)' : ''}
                </Text>
              ))}
          </View>
        ))
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#020617', gap: 12 },
  walletCard: { backgroundColor: '#0f172a', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#1e293b' },
  walletLabel: { color: '#94a3b8', fontSize: 12 },
  walletAmt: { color: '#10b981', fontSize: 24, fontWeight: '800', marginTop: 4 },
  tabs: { flexDirection: 'row', gap: 8 },
  tab: { flex: 1, padding: 12, borderRadius: 12, backgroundColor: '#0f172a', alignItems: 'center' },
  chip: { flex: 1, padding: 8, borderRadius: 10, backgroundColor: '#1e293b', alignItems: 'center' },
  tabActive: { backgroundColor: '#10b981' },
  tabText: { color: '#fff', fontWeight: '700', fontSize: 12 },
  input: { backgroundColor: '#0f172a', borderWidth: 1, borderColor: '#1e293b', borderRadius: 12, padding: 12, color: '#fff' },
  card: { backgroundColor: '#0f172a', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#1e293b', gap: 8 },
  cardTitle: { color: '#fff', fontSize: 16, fontWeight: '700' },
  cardSub: { color: '#94a3b8', fontSize: 13 },
  price: { color: '#f59e0b', fontWeight: '700', fontSize: 13 },
  code: { color: '#10b981', fontWeight: '700', fontSize: 12 },
  otpText: { color: '#fbbf24', fontWeight: '700', fontSize: 14 },
  btn: { backgroundColor: '#10b981', padding: 12, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
