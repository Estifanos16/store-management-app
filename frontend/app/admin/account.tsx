import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Alert,
  Pressable,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '@/src/contexts/AuthContext';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

export default function AdminAccountScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user, logout } = useAuth();

  const handleLogout = async () => {
    Alert.alert('Sign out', 'Sign out of your platform admin account?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await logout();
          router.replace('/login');
        },
      },
    ]);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <Pressable onPress={() => router.back()} style={styles.backButton}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            tintColor={colors.primary}
            size={20}
          />
          <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
        </Pressable>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' }}
            tintColor={colors.primary}
            size={56}
          />
          <Text style={[styles.name, { color: colors.text }]}>{user?.name ?? 'Platform Admin'}</Text>
          <Text style={[styles.email, { color: colors.textSecondary }]}>{user?.email ?? ''}</Text>
          <View style={[styles.rolePill, { backgroundColor: colors.primary }]}>
            <Text style={styles.rolePillText}>SUPERADMIN</Text>
          </View>
        </View>

        <Card style={styles.card}>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Account type</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>Platform Admin</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Shop memberships</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>None (platform-level)</Text>
          </View>
        </Card>

        <View style={styles.actions}>
          <Button
            title="Edit Profile"
            onPress={() => router.push('/profile')}
            variant="outline"
            icon={{ ios: 'person', android: 'person', web: 'person' }}
            style={styles.actionButton}
          />
          <Button
            title="Change Password"
            onPress={() => router.push('/change-password')}
            variant="outline"
            icon={{ ios: 'key', android: 'key', web: 'key' }}
            style={styles.actionButton}
          />
          <Button
            title="Sign Out"
            onPress={handleLogout}
            variant="destructive"
            icon={{ ios: 'arrow.right.square', android: 'exit_to_app', web: 'exit_to_app' }}
            style={styles.actionButton}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollContent: { padding: 20 },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginBottom: 12, paddingVertical: 4 },
  backText: { fontSize: 15, fontWeight: '600', marginLeft: 2 },
  header: { alignItems: 'center', marginBottom: 24 },
  name: { fontSize: 24, fontWeight: '700', marginTop: 12 },
  email: { fontSize: 14, marginTop: 4 },
  rolePill: {
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 4,
    marginTop: 10,
  },
  rolePillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  card: { padding: 16, marginBottom: 20 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 14 },
  rowValue: { fontSize: 14, fontWeight: '600' },
  actions: { marginBottom: 20 },
  actionButton: { marginBottom: 12 },
});
