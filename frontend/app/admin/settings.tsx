import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/src/contexts/AuthContext';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

export default function AdminSettingsScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user } = useAuth();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={[styles.title, { color: colors.text }]}>Settings</Text>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Platform</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            Platform-level configuration is managed through the Super Admin account.
            There are no additional platform settings to configure yet.
          </Text>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Signed in as</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{user?.email ?? '—'}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Role</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>Super Admin</Text>
          </View>
        </Card>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Account & Security</Text>
          <Button
            title="View Profile"
            onPress={() => router.push('/admin/account')}
            variant="outline"
            icon={{ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }}
            style={styles.button}
          />
          <Button
            title="Change Password"
            onPress={() => router.push('/change-password')}
            variant="outline"
            icon={{ ios: 'key', android: 'key', web: 'key' }}
            style={styles.button}
          />
        </Card>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Administration</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            Shop suspension, user account control and audit history are managed from the
            Overview, Shops, Users and Audit tabs.
          </Text>
          <View style={styles.linkRow}>
            <SymbolView name={{ ios: 'list.bullet.clipboard', android: 'assignment', web: 'assignment' }} tintColor={colors.primary} size={18} />
            <Text style={[styles.linkText, { color: colors.primary }]} onPress={() => router.push('/admin/audit' as any)}>
              Open Audit Log
            </Text>
          </View>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, marginBottom: 16 },
  card: { padding: 16, marginBottom: 14 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  cardBody: { fontSize: 13, lineHeight: 19, marginBottom: 10 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 14 },
  rowValue: { fontSize: 14, fontWeight: '600' },
  button: { marginBottom: 10 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 },
  linkText: { fontSize: 14, fontWeight: '600' },
});
