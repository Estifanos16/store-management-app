import React, { useState } from 'react';
import {
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useAuth } from '@/src/contexts/AuthContext';
import { authApi } from '@/src/services/api/authApi';

export default function ChangePasswordScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user, refreshUser } = useAuth();

  const forced = Boolean(user?.mustChangePassword);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  const handleSubmit = async () => {
    if (!current || !next || !confirm) {
      Alert.alert('Missing fields', 'Please fill in all fields.');
      return;
    }
    if (next.length < 8) {
      Alert.alert('Weak password', 'The new password must be at least 8 characters.');
      return;
    }
    if (next !== confirm) {
      Alert.alert('Mismatch', 'New passwords do not match.');
      return;
    }

    setIsLoading(true);
    try {
      await authApi.changePassword(current, next);
      await refreshUser();
      // SUPERADMIN has no shop memberships — send them to the platform
      // admin interface instead of the shop tabs.
      const verified = Boolean(
        user?.emailVerifiedAt && user?.phone && user?.phoneVerifiedAt,
      );
      const target = !verified
        ? '/verify'
        : user?.platformRole === 'SUPERADMIN' || user?.role === 'superadmin'
          ? '/admin/overview'
          : '/(tabs)';
      Alert.alert('Password updated', 'Your password has been changed.', [
        { text: 'OK', onPress: () => router.replace(target) },
      ]);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to change password');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        {!forced && (
          <TouchableOpacity onPress={() => router.back()} style={styles.backRow}>
            <SymbolView
              name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
              tintColor={colors.primary}
              size={22}
            />
            <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
          </TouchableOpacity>
        )}

        <SymbolView
          name={{ ios: 'lock.shield', android: 'shield', web: 'shield' }}
          tintColor={colors.primary}
          size={56}
        />
        <Text style={[styles.title, { color: colors.text }]}>Change Password</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {forced
            ? 'You are using a temporary password. Set a new password to continue.'
            : 'Choose a strong password you will remember.'}
        </Text>

        <Text style={[styles.label, { color: colors.text }]}>Current password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Current password"
          placeholderTextColor={colors.textSecondary}
          value={current}
          onChangeText={setCurrent}
          secureTextEntry
          autoCapitalize="none"
        />

        <Text style={[styles.label, { color: colors.text }]}>New password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="At least 8 characters"
          placeholderTextColor={colors.textSecondary}
          value={next}
          onChangeText={setNext}
          secureTextEntry
          autoCapitalize="none"
        />

        <Text style={[styles.label, { color: colors.text }]}>Confirm new password</Text>
        <TextInput
          style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Repeat new password"
          placeholderTextColor={colors.textSecondary}
          value={confirm}
          onChangeText={setConfirm}
          secureTextEntry
          autoCapitalize="none"
        />

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }, isLoading && { opacity: 0.6 }]}
          onPress={handleSubmit}
          disabled={isLoading}
        >
          {isLoading ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>{forced ? 'Set New Password' : 'Update Password'}</Text>
          )}
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  backText: { fontSize: 16, fontWeight: '600', marginLeft: 4 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center', marginTop: 12 },
  subtitle: { fontSize: 14, textAlign: 'center', marginTop: 8, marginBottom: 24, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
  },
  button: {
    marginTop: 28,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
});
