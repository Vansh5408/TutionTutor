import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { formatMoney } from '@tutorpulse/shared';
import { mobileApi } from '../../src/lib/mobile-api';

export default function AdminMobileScreen() {
  const [kpis, setKpis] = useState<{
    grossVolumeMinor: number;
    platformRevenueMinor: number;
    pendingKycCount: number;
    pendingPayoutsCount: number;
  } | null>(null);
  const [kycList, setKycList] = useState<
    Array<{ id: string; headline: string; user: { name: string; email: string } }>
  >([]);
  const [payouts, setPayouts] = useState<
    Array<{ id: string; amountMinor: number; status: string; teacher: { user: { name: string } } }>
  >([]);

  const loadAdmin = useCallback(async () => {
    try {
      const [ov, kyc, pay] = await Promise.all([
        mobileApi.get<{ kpis: typeof kpis }>('/api/v1/admin/overview'),
        mobileApi.get<{ teachers: typeof kycList }>('/api/v1/admin/kyc?status=PENDING_REVIEW'),
        mobileApi.get<{ payouts: typeof payouts }>('/api/v1/admin/payouts'),
      ]);
      setKpis(ov.kpis);
      setKycList(kyc.teachers);
      setPayouts(pay.payouts.filter((p) => p.status === 'PENDING'));
    } catch {
      // handled gracefully
    }
  }, []);

  useEffect(() => {
    void loadAdmin();
  }, [loadAdmin]);

  const approveKyc = async (teacherId: string) => {
    await mobileApi.patch(`/api/v1/admin/kyc/${teacherId}`, {
      status: 'APPROVED',
      notes: 'Approved via Admin Mobile',
    });
    Alert.alert('Approved', 'Teacher is now live.');
    void loadAdmin();
  };

  const payPayout = async (payoutId: string) => {
    await mobileApi.patch(`/api/v1/admin/payouts/${payoutId}`, {
      status: 'PAID',
      referenceId: `MOB-${Date.now()}`,
    });
    Alert.alert('Settled', 'Payout marked PAID.');
    void loadAdmin();
  };

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={styles.heading}>Admin Command (Mobile)</Text>
      {kpis && (
        <View style={styles.card}>
          <Text style={styles.title}>GMV: {formatMoney(kpis.grossVolumeMinor, 'INR', { compact: true })}</Text>
          <Text style={styles.sub}>
            Revenue: {formatMoney(kpis.platformRevenueMinor, 'INR', { compact: true })} • Pending KYC: {kpis.pendingKycCount} • Payouts: {kpis.pendingPayoutsCount}
          </Text>
        </View>
      )}

      <Text style={styles.section}>Pending Teacher KYC ({kycList.length})</Text>
      {kycList.map((t) => (
        <View key={t.id} style={styles.card}>
          <Text style={styles.title}>{t.user.name}</Text>
          <Text style={styles.sub}>{t.headline}</Text>
          <Pressable style={styles.btn} onPress={() => approveKyc(t.id)}>
            <Text style={styles.btnText}>Approve Teacher KYC</Text>
          </Pressable>
        </View>
      ))}

      <Text style={styles.section}>Pending Payouts ({payouts.length})</Text>
      {payouts.map((p) => (
        <View key={p.id} style={styles.card}>
          <Text style={styles.title}>
            {p.teacher.user.name} — {formatMoney(p.amountMinor, 'INR', { compact: true })}
          </Text>
          <Pressable style={styles.btn} onPress={() => payPayout(p.id)}>
            <Text style={styles.btnText}>Approve & Mark Paid</Text>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, backgroundColor: '#020617', gap: 12 },
  heading: { color: '#fff', fontSize: 22, fontWeight: '800' },
  section: { color: '#f59e0b', fontSize: 13, fontWeight: '700', marginTop: 6 },
  card: { backgroundColor: '#0f172a', borderRadius: 16, padding: 16, borderWidth: 1, borderColor: '#1e293b', gap: 8 },
  title: { color: '#fff', fontSize: 16, fontWeight: '700' },
  sub: { color: '#94a3b8', fontSize: 13 },
  btn: { backgroundColor: '#10b981', padding: 12, borderRadius: 10, alignItems: 'center' },
  btnText: { color: '#fff', fontWeight: '700', fontSize: 13 },
});
