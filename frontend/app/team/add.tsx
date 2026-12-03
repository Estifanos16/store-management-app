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

export default function AddMemberScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop, isOwner } = useAuth();

  const [query, setQuery] = useState('');
  const [results, setResults] = useState<MemberCandidate[]>([]);
  const [searching, setSearching] = useState(false);
  const [selected, setSelected] = useState<MemberCandidate | null>(null);
  const [adding, setAdding] = useState(false);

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

        <Text style={[styles.title, { color: colors.text }]}>Add Existing User</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Shop: {currentShop?.name}. The user keeps their account and is added as a SELLER.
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
            <Text style={[styles.subtitle, { color: colors.textSecondary, marginBottom: 0 }]}>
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
  subtitle: { fontSize: 14, marginTop: 6, marginBottom: 20, lineHeight: 20 },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
    fontSize: 16,
    marginBottom: 16,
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
