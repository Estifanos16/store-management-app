import React, { useEffect, useState } from 'react';
import {
  View,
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
import { isValidPhone } from '@/src/utils/phone';

export default function VerifyScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user, refreshUser, logout } = useAuth();

  const [verifyTarget, setVerifyTarget] = useState<'email' | 'phone' | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);
  const [phoneInput, setPhoneInput] = useState('');

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [resendIn]);

  const emailVerified = Boolean(user?.emailVerifiedAt);
  const phoneVerified = Boolean(user?.phone && user?.phoneVerifiedAt);
  const hasPhone = Boolean(user?.phone);

  const requestCode = async (type: 'email' | 'phone') => {
    setIsBusy(true);
    try {
      await authApi.requestVerification(type);
      setVerifyTarget(type);
      setOtpCode('');
      setResendIn(60);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to send code');
    } finally {
      setIsBusy(false);
    }
  };

  const confirmCode = async () => {
    if (!verifyTarget || !/^\d{6}$/.test(otpCode)) {
      Alert.alert('Invalid code', 'Enter the 6-digit code.');
      return;
    }
    setIsBusy(true);
    try {
      await authApi.confirmVerification(verifyTarget, otpCode);
      await refreshUser();
      setVerifyTarget(null);
      setOtpCode('');
      Alert.alert('Verified', `${verifyTarget === 'email' ? 'Email' : 'Phone number'} verified successfully.`);
    } catch (error) {
      Alert.alert('Verification failed', error instanceof Error ? error.message : 'Invalid code');
    } finally {
      setIsBusy(false);
    }
  };

  const savePhone = async () => {
    if (!isValidPhone(phoneInput)) {
      Alert.alert('Invalid phone', 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567).');
      return;
    }
    setIsBusy(true);
    try {
      await authApi.updateProfile({ phone: phoneInput.trim() });
      await refreshUser();
      Alert.alert('Saved', 'Phone number saved. You can now verify it.');
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to save phone number');
    } finally {
      setIsBusy(false);
    }
  };

  const contactRow = (type: 'email' | 'phone', label: string, value: string | undefined, verified: boolean) => (
    <View style={[styles.row, { borderBottomColor: colors.border }]}>
      <View style={styles.rowInfo}>
        <Text style={[styles.rowLabel, { color: colors.text }]}>{label}</Text>
        <Text style={[styles.rowValue, { color: colors.textSecondary }]} numberOfLines={1}>
          {value || '—'}
        </Text>
        <Text style={[styles.rowStatus, { color: verified ? '#2e7d32' : '#e65100' }]}>
          {verified ? 'Verified' : 'Not verified'}
        </Text>
      </View>
      {!verified && verifyTarget !== type && (
        <TouchableOpacity
          style={[styles.verifyButton, { borderColor: colors.primary }]}
          onPress={() => requestCode(type)}
          disabled={isBusy}
        >
          <Text style={[styles.verifyButtonText, { color: colors.primary }]}>Verify</Text>
        </TouchableOpacity>
      )}
    </View>
  );

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <SymbolView
          name={{ ios: 'checkmark.shield', android: 'verified_user', web: 'verified_user' }}
          tintColor={colors.primary}
          size={40}
          style={styles.icon}
        />
        <Text style={[styles.title, { color: colors.text }]}>Verify your account</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          For your security, verify both your email and phone number before continuing.
        </Text>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          {contactRow('email', 'Email', user?.email, emailVerified)}
          {hasPhone
            ? contactRow('phone', 'Phone', user?.phone, phoneVerified)
            : (
              <View style={[styles.row, { borderBottomColor: colors.border }]}>
                <View style={styles.rowInfo}>
                  <Text style={[styles.rowLabel, { color: colors.text }]}>Phone</Text>
                  <Text style={[styles.rowStatus, { color: '#e65100' }]}>Not added</Text>
                </View>
              </View>
            )}

          {!hasPhone && (
            <View style={styles.phoneForm}>
              <Text style={[styles.label, { color: colors.text }]}>Add a phone number</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={phoneInput}
                onChangeText={setPhoneInput}
                placeholder="e.g. 0912345678 or +251911234567"
                placeholderTextColor={colors.textSecondary}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="phone-pad"
              />
              <TouchableOpacity
                style={[styles.button, { backgroundColor: colors.primary }, isBusy && { opacity: 0.6 }]}
                onPress={savePhone}
                disabled={isBusy}
              >
                {isBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Save phone number</Text>}
              </TouchableOpacity>
            </View>
          )}

          {verifyTarget && (
            <View style={[styles.otpCard, { backgroundColor: colors.background, borderColor: colors.border }]}>
              <Text style={[styles.otpTitle, { color: colors.text }]}>
                Enter the 6-digit code sent to your {verifyTarget === 'email' ? 'email' : 'phone number'}
              </Text>
              <TextInput
                style={[styles.input, styles.otpInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                value={otpCode}
                onChangeText={(t) => setOtpCode(t.replace(/\D/g, '').slice(0, 6))}
                keyboardType="number-pad"
                maxLength={6}
                placeholder="000000"
                placeholderTextColor={colors.textSecondary}
              />
              <TouchableOpacity
                style={[styles.button, { backgroundColor: colors.primary }, isBusy && { opacity: 0.6 }]}
                onPress={confirmCode}
                disabled={isBusy}
              >
                {isBusy ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Confirm Code</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => requestCode(verifyTarget)}
                disabled={resendIn > 0 || isBusy}
                style={styles.resendRow}
              >
                <Text style={[styles.resendText, { color: resendIn > 0 ? colors.textSecondary : colors.primary }]}>
                  {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>

        <TouchableOpacity
          style={styles.logoutRow}
          onPress={async () => {
            await logout();
            router.replace('/login');
          }}
        >
          <Text style={[styles.logoutText, { color: colors.textSecondary }]}>Log out</Text>
        </TouchableOpacity>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 24, paddingBottom: 48, alignItems: 'center' },
  icon: { marginTop: 24, marginBottom: 12 },
  title: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5, textAlign: 'center' },
  subtitle: { fontSize: 14, textAlign: 'center', marginTop: 8, marginBottom: 24, lineHeight: 20 },
  card: { width: '100%', borderRadius: 16, padding: 8, borderWidth: 1, marginBottom: 20 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowInfo: { flex: 1 },
  rowLabel: { fontSize: 14, fontWeight: '600' },
  rowValue: { fontSize: 13, marginTop: 2 },
  rowStatus: { fontSize: 12, fontWeight: '600', marginTop: 2 },
  verifyButton: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  verifyButtonText: { fontSize: 13, fontWeight: '700' },
  phoneForm: { padding: 12 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    marginBottom: 12,
  },
  button: {
    borderRadius: 12,
    padding: 14,
    alignItems: 'center',
    minHeight: 50,
    justifyContent: 'center',
  },
  buttonText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  otpCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    margin: 12,
  },
  otpTitle: { fontSize: 14, fontWeight: '600', marginBottom: 10, lineHeight: 19 },
  otpInput: { textAlign: 'center', fontSize: 22, letterSpacing: 8, marginBottom: 10 },
  resendRow: { alignItems: 'center', marginTop: 12, paddingVertical: 4 },
  resendText: { fontSize: 14, fontWeight: '600' },
  logoutRow: { paddingVertical: 12 },
  logoutText: { fontSize: 14, fontWeight: '600' },
});
