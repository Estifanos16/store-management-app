import React, { useState } from 'react';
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
import { teamApi, MemberCandidate } from '@/src/services/api/teamApi';
import { Button, Card } from '@/src/components/common';
import { isValidPhone } from '@/src/utils/phone';

type AddMode = 'existing' | 'register';

export default function AddMemberScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop, isOwner } = useAuth();

  const [mode, setMode] = useState<AddMode>('existing');

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MemberCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<MemberCandidate | null>(null);
  const [adding, setAdding] = useState(false);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [registering, setRegistering] = useState(false);

  const search = async (q: string) => {
    setQuery(q);
    setSelected(null);
    if (!currentShop || q.trim().length < 2) {
      setResults([]);
      return;
    }
    setSearching(true);
    try {
      setResults(await teamApi.searchCandidates(currentShop.id, q.trim()));
    } catch {
      setResults([]);
    } finally {
      setSearching(false);
    }
  };

  const confirmAdd = () => {
    if (!currentShop || !selected) return;
    Alert.alert(
      'Add member?',
      `Add ${selected.name} (${selected.email}) to ${currentShop.name} as a SELLER?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            setAdding(true);
            try {
              await teamApi.addMember(currentShop.id, selected.id);
              Alert.alert('Member added', `${selected.name} can now access ${currentShop.name}.`, [
                { text: 'OK', onPress: () => router.back() },
              ]);
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to add member');
            } finally {
              setAdding(false);
            }
          },
        },
      ],
    );
  };

  const confirmRegister = () => {
    if (!currentShop) return;
    if (!name.trim() || !email.trim() || password.length < 8) {
      Alert.alert('Missing fields', 'Name, email, and a password of at least 8 characters are required.');
      return;
    }
    if (!isValidPhone(phone)) {
      Alert.alert('Invalid phone', 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567), or leave it empty.');
      return;
    }
    Alert.alert(
      'Register member?',
      `Create a new SELLER account for ${name.trim()} (${email.trim().toLowerCase()}) in ${currentShop.name}? They will set their own password on first login.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Register',
          onPress: async () => {
            setRegistering(true);
            try {
              await teamApi.registerMember(currentShop.id, {
                name: name.trim(),
                email: email.trim().toLowerCase(),
                phone: phone.trim() === '' ? undefined : phone.trim(),
                password,
              });
              Alert.alert('Member registered', `${name.trim()} was added to ${currentShop.name} as a SELLER.`, [
                { text: 'OK', onPress: () => router.back() },
              ]);
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to register member');
            } finally {
              setRegistering(false);
            }
          },
        },
      ],
    );
  };

  if (!isOwner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>Add Member</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Only shop owners can manage members.
        </Text>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={[styles.container, { backgroundColor: colors.background }]}
    >
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        <TouchableOpacity onPress={() => router.back()} style={styles.backRow}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            tintColor={colors.primary}
            size={22}
          />
          <Text style={[styles.backText, { color: colors.primary }]}>Members</Text>
        </TouchableOpacity>

        <Text style={[styles.title, { color: colors.text }]}>Add Member</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Shop: {currentShop?.name}
        </Text>

        <View style={styles.modeRow}>
          {(['existing', 'register'] as const).map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => setMode(m)}
              style={[
                styles.modeChip,
                { borderColor: mode === m ? colors.primary : colors.border, backgroundColor: mode === m ? colors.primary : colors.card },
              ]}
            >
              <Text style={[styles.modeChipText, { color: mode === m ? '#fff' : colors.text }]}>
                {m === 'existing' ? 'Existing User' : 'Register New'}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {mode === 'existing' ? (
          <>
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              Search for a registered user. They are added as a SELLER.
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Search by name or email"
              placeholderTextColor={colors.textSecondary}
              value={query}
              onChangeText={search}
              autoCapitalize="none"
              autoCorrect={false}
            />

            {searching && <ActivityIndicator size="small" color={colors.primary} style={styles.busy} />}

            {!selected && results.length > 0 && (
              <View>
                {results.map((u) => {
                  const already = u.existingMembership !== null;
                  return (
                    <TouchableOpacity
                      key={u.id}
                      style={[styles.resultCard, { borderColor: colors.border, backgroundColor: colors.card }]}
                      onPress={() => !already && setSelected(u)}
                      disabled={already || !u.active}
                    >
                      <View style={[styles.avatar, { backgroundColor: already || !u.active ? colors.textSecondary : colors.primary }]}>
                        <Text style={styles.avatarText}>{u.name.charAt(0).toUpperCase()}</Text>
                      </View>
                      <View style={styles.resultInfo}>
                        <Text style={[styles.resultName, { color: colors.text }]}>{u.name}</Text>
                        <Text style={[styles.resultEmail, { color: colors.textSecondary }]}>{u.email}</Text>
                        {already && (
                          <Text style={[styles.resultNote, { color: colors.warning }]}>
                            Already a {u.existingMembership?.role} in this shop
                          </Text>
                        )}
                        {!u.active && !already && (
                          <Text style={[styles.resultNote, { color: colors.error }]}>Account deactivated</Text>
                        )}
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}

            {!selected && query.trim().length >= 2 && !searching && results.length === 0 && (
              <Card style={styles.emptyCard}>
                <Text style={[styles.hint, { color: colors.textSecondary, marginBottom: 0 }]}>
                  No registered users found.
                </Text>
              </Card>
            )}

            {selected && (
              <Card style={styles.selectedCard}>
                <Text style={[styles.selectedTitle, { color: colors.text }]}>Selected member</Text>
                <Text style={[styles.resultName, { color: colors.text }]}>{selected.name}</Text>
                <Text style={[styles.resultEmail, { color: colors.textSecondary }]}>{selected.email}</Text>
                <Text style={[styles.roleNote, { color: colors.textSecondary }]}>
                  Role: SELLER — owners cannot create OWNER memberships.
                </Text>
                <Button
                  title={adding ? 'Adding…' : 'Confirm Add as Seller'}
                  onPress={confirmAdd}
                  disabled={adding}
                  style={styles.confirmButton}
                />
                <Button title="Choose a different user" variant="outline" onPress={() => setSelected(null)} />
              </Card>
            )}
          </>
        ) : (
          <>
            <Text style={[styles.hint, { color: colors.textSecondary }]}>
              Create a new SELLER account. They will set their own password on first login.
            </Text>
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Full name"
              placeholderTextColor={colors.textSecondary}
              value={name}
              onChangeText={setName}
              autoCapitalize="words"
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Email address"
              placeholderTextColor={colors.textSecondary}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Phone number (optional, e.g. 0912345678)"
              placeholderTextColor={colors.textSecondary}
              value={phone}
              onChangeText={setPhone}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="phone-pad"
            />
            <TextInput
              style={[styles.input, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Initial password (min 8 characters)"
              placeholderTextColor={colors.textSecondary}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
            />
            <Card style={styles.selectedCard}>
              <Text style={[styles.roleNote, { color: colors.textSecondary, marginBottom: 0 }]}>
                Role: SELLER — assigned automatically for {currentShop?.name}.
              </Text>
            </Card>
            <Button
              title={registering ? 'Registering…' : 'Register New Seller'}
              onPress={confirmRegister}
              disabled={registering}
              style={styles.confirmButton}
            />
          </>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 16 },
  backText: { fontSize: 16, fontWeight: '600', marginLeft: 4 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, marginTop: 6, marginBottom: 12, lineHeight: 20 },
  hint: { fontSize: 13, marginBottom: 12, lineHeight: 18 },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  modeChip: { flex: 1, borderWidth: 1, borderRadius: 16, paddingVertical: 9, alignItems: 'center' },
  modeChipText: { fontSize: 13, fontWeight: '600' },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    marginBottom: 12,
  },
  busy: { marginBottom: 12 },
  resultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 10,
  },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  resultInfo: { flex: 1, marginLeft: 12 },
  resultName: { fontSize: 15, fontWeight: '600' },
  resultEmail: { fontSize: 13, marginTop: 2 },
  resultNote: { fontSize: 12, marginTop: 4, fontWeight: '600' },
  emptyCard: { padding: 24, alignItems: 'center' },
  selectedCard: { padding: 16, marginTop: 8 },
  selectedTitle: { fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 },
  roleNote: { fontSize: 13, marginTop: 8, marginBottom: 16 },
  confirmButton: { marginBottom: 10 },
});
