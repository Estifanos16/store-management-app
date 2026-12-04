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

export default function ProfileScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user, currentShop, refreshUser } = useAuth();

  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [isSaving, setIsSaving] = useState(false);

  // Re-sync the form whenever the authenticated user record changes (initial
  // hydration, post-verification refresh, etc.) so a saved phone number is
  // never displayed as empty — and never overwritten by a stale blank value.
  // Adjust-state-during-render pattern (React docs) instead of an effect.
  const [syncedUser, setSyncedUser] = useState({
    id: user?.id,
    name: user?.name,
    email: user?.email,
    phone: user?.phone,
  });
  if (
    syncedUser.id !== user?.id ||
    syncedUser.name !== user?.name ||
    syncedUser.email !== user?.email ||
    syncedUser.phone !== user?.phone
  ) {
    setSyncedUser({ id: user?.id, name: user?.name, email: user?.email, phone: user?.phone });
    setName(user?.name ?? '');
    setEmail(user?.email ?? '');
    setPhone(user?.phone ?? '');
  }
  const [verifyTarget, setVerifyTarget] = useState<'email' | 'phone' | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [isVerifying, setIsVerifying] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const t = setInterval(() => setResendIn((s) => s - 1), 1000);
    return () => clearInterval(t);
  }, [resendIn]);

  const startVerification = async (type: 'email' | 'phone') => {
    setIsVerifying(true);
    try {
      await authApi.requestVerification(type);
      setVerifyTarget(type);
      setOtpCode('');
      setResendIn(60);
      Alert.alert('Code sent', `A verification code was sent to your ${type === 'email' ? 'email' : 'phone number'}.`);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to send code');
    } finally {
      setIsVerifying(false);
    }
  };

  const confirmVerification = async () => {
    if (!verifyTarget || !/^\d{6}$/.test(otpCode)) {
      Alert.alert('Invalid code', 'Enter the 6-digit code.');
      return;
    }
    setIsVerifying(true);
    try {
      await authApi.confirmVerification(verifyTarget, otpCode);
      await refreshUser();
      setVerifyTarget(null);
      setOtpCode('');
      Alert.alert('Verified', `${verifyTarget === 'email' ? 'Email' : 'Phone number'} verified successfully.`);
    } catch (error) {
      Alert.alert('Verification failed', error instanceof Error ? error.message : 'Invalid code');
    } finally {
      setIsVerifying(false);
    }
  };

  const handleSave = async () => {
    if (!name.trim()) {
      Alert.alert('Missing name', 'Please enter your full name.');
      return;
    }
    if (!isValidPhone(phone)) {
      Alert.alert('Invalid phone', 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567), or leave it empty.');
      return;
    }
    setIsSaving(true);
    try {
      await authApi.updateProfile({
        name: name.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() === '' ? null : phone.trim(),
      });
      await refreshUser();
      Alert.alert('Saved', 'Profile updated.', [{ text: 'OK', onPress: () => router.back() }]);
    } catch (error) {
      Alert.alert('Error', error instanceof Error ? error.message : 'Failed to update profile');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backRow}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            tintColor={colors.primary}
            size={22}
          />
          <Text style={[styles.backText, { color: colors.primary }]}>Back</Text>
        </TouchableOpacity>

        <Text style={[styles.title, { color: colors.text }]}>My Profile</Text>

        <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Account</Text>

          <Text style={[styles.label, { color: colors.text }]}>Full name</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
          />

          <Text style={[styles.label, { color: colors.text }]}>Email / username</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
            value={email}
            onChangeText={setEmail}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="email-address"
          />

          <Text style={[styles.label, { color: colors.text }]}>Phone number</Text>
          <TextInput
            style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
            value={phone}
            onChangeText={setPhone}
            placeholder="e.g. 0912345678 or +251911234567"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="phone-pad"
          />

          <Text style={[styles.hint, { color: colors.textSecondary, marginTop: -4 }]}>
            Save your profile before verifying contact details.
          </Text>

          {(['email', 'phone'] as const).map((type) => {
            const value = type === 'email' ? user?.email : user?.phone;
            const verifiedAt = type === 'email' ? user?.emailVerifiedAt : user?.phoneVerifiedAt;
            const hasValue = Boolean(value);
            return (
              <View key={type} style={[styles.verifyRow, { borderBottomColor: colors.border }]}>
                <View style={styles.verifyInfo}>
                  <Text style={[styles.verifyLabel, { color: colors.text }]}>
                    {type === 'email' ? 'Email' : 'Phone'} verification
                  </Text>
                  <Text style={[styles.verifyStatus, { color: verifiedAt ? '#2e7d32' : colors.textSecondary }]}>
                    {!hasValue
                      ? 'No contact info saved'
                      : verifiedAt
                        ? `Verified${verifiedAt ? ` on ${new Date(verifiedAt).toLocaleDateString()}` : ''}`
                        : 'Not verified'}
                  </Text>
                </View>
                {hasValue && !verifiedAt && verifyTarget !== type && (
                  <TouchableOpacity
                    style={[styles.verifyButton, { borderColor: colors.primary }]}
                    onPress={() => startVerification(type)}
                    disabled={isVerifying}
                  >
                    <Text style={[styles.verifyButtonText, { color: colors.primary }]}>Verify</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}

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
                style={[styles.button, { backgroundColor: colors.primary }, isVerifying && { opacity: 0.6 }]}
                onPress={confirmVerification}
                disabled={isVerifying}
              >
                {isVerifying ? <ActivityIndicator color="#fff" /> : <Text style={styles.buttonText}>Confirm Code</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => startVerification(verifyTarget)}
                disabled={resendIn > 0 || isVerifying}
                style={styles.resendRow}
              >
                <Text style={[styles.resendText, { color: resendIn > 0 ? colors.textSecondary : colors.primary }]}>
                  {resendIn > 0 ? `Resend code in ${resendIn}s` : 'Resend code'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
            <SymbolView
              name={{ ios: 'person.badge.shield.checkmark', android: 'verified_user', web: 'verified_user' }}
              tintColor={colors.primary}
              size={20}
            />
            <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Role</Text>
            <Text style={[styles.infoValue, { color: colors.text }]}>
              {user?.platformRole === 'SUPERADMIN' || user?.role === 'superadmin'
                ? 'Super Admin'
                : currentShop?.role === 'OWNER'
                  ? 'Owner'
                  : 'Seller'}
            </Text>
          </View>

          <View style={[styles.infoRow, { borderBottomColor: colors.border }]}>
            <SymbolView
              name={{ ios: 'building.2', android: 'store', web: 'store' }}
              tintColor={colors.primary}
              size={20}
            />
            <Text style={[styles.infoLabel, { color: colors.textSecondary }]}>Shop</Text>
            <Text style={[styles.infoValue, { color: colors.text }]}>
              {currentShop?.name ?? '—'}
            </Text>
          </View>

          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Your role and shop are assigned by the shop owner and cannot be changed here.
          </Text>
        </View>

        <TouchableOpacity
          style={[styles.button, { backgroundColor: colors.primary }, isSaving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={isSaving}
        >
          {isSaving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text style={styles.buttonText}>Save Profile</Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity style={styles.linkRow} onPress={() => router.push('/change-password')}>
          <SymbolView
            name={{ ios: 'lock', android: 'lock', web: 'lock' }}
            tintColor={colors.primary}
            size={18}
          />
          <Text style={[styles.linkText, { color: colors.primary }]}>Change password</Text>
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
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5, marginBottom: 20 },
  card: { borderRadius: 16, padding: 20, borderWidth: 1, marginBottom: 20 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 16 },
  label: { fontSize: 14, fontWeight: '600', marginBottom: 8, marginTop: 8 },
  input: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    fontSize: 15,
    marginBottom: 12,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  infoLabel: { fontSize: 14, marginLeft: 12, flex: 1 },
  infoValue: { fontSize: 15, fontWeight: '600' },
  verifyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  verifyInfo: { flex: 1 },
  verifyLabel: { fontSize: 14, fontWeight: '600' },
  verifyStatus: { fontSize: 13, marginTop: 2 },
  verifyButton: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  verifyButtonText: { fontSize: 13, fontWeight: '700' },
  otpCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginTop: 12,
    marginBottom: 4,
  },
  otpTitle: { fontSize: 14, fontWeight: '600', marginBottom: 12, lineHeight: 19 },
  otpInput: { textAlign: 'center', fontSize: 22, letterSpacing: 8, marginBottom: 12 },
  resendRow: { alignItems: 'center', marginTop: 12, paddingVertical: 4 },
  resendText: { fontSize: 14, fontWeight: '600' },
  hint: { fontSize: 12, marginTop: 12, lineHeight: 17 },
  button: {
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    minHeight: 52,
    justifyContent: 'center',
  },
  buttonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  linkRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', marginTop: 20, gap: 8 },
  linkText: { fontSize: 15, fontWeight: '600' },
});
