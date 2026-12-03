import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Pressable,
  TextInput,
  Modal,
  FlatList,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminMember, AdminUser } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';
import { isValidPhone } from '@/src/utils/phone';

type RoleFilter = 'ALL' | 'OWNER' | 'SELLER';
type StatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

const initials = (name: string) =>
  name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p.charAt(0).toUpperCase())
    .join('') || '?';

const addedByLabel = (m: AdminMember) => {
  if (!m.addedBy) return 'Unknown';
  if (m.addedBy.platformRole === 'SUPERADMIN') return `${m.addedBy.name} (Platform Admin)`;
  return `${m.addedBy.name} (Shop Owner)`;
};

export default function AdminShopMembersScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [members, setMembers] = useState<AdminMember[]>([]);
  const [shopName, setShopName] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [busyId, setBusyId] = useState<string | null>(null);

  const [addOpen, setAddOpen] = useState(false);
  const [addMode, setAddMode] = useState<'existing' | 'register'>('existing');
  const [userQuery, setUserQuery] = useState('');
  const [userResults, setUserResults] = useState<AdminUser[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUser, setSelectedUser] = useState<AdminUser | null>(null);
  const [selectedRole, setSelectedRole] = useState<'OWNER' | 'SELLER'>('SELLER');
  const [adding, setAdding] = useState(false);
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [registering, setRegistering] = useState(false);

  const loadMembers = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const data = await adminApi.getMembers(id);
      setMembers(data.members);
      setShopName(data.shop.name);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load members');
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(loadMembers, 0);
    return () => clearTimeout(timer);
  }, [loadMembers]);

  const searchUsers = useCallback(async (q: string) => {
    setUserQuery(q);
    setSelectedUser(null);
    if (q.trim().length < 2) {
      setUserResults([]);
      return;
    }
    setSearchingUsers(true);
    try {
      const data = await adminApi.getUsers({ q: q.trim(), pageSize: 10 });
      // Exclude users already in this shop and SUPERADMIN platform accounts.
      const memberIds = new Set(members.map((m) => m.userId));
      setUserResults(
        data.users.filter(
          (u) => u.platformRole !== 'SUPERADMIN' && !memberIds.has(u.id),
        ),
      );
    } catch {
      setUserResults([]);
    } finally {
      setSearchingUsers(false);
    }
  }, [members]);

  const counts = useMemo(() => {
    const active = members.filter((m) => m.membershipActive).length;
    return {
      total: members.length,
      owners: members.filter((m) => m.role === 'OWNER').length,
      sellers: members.filter((m) => m.role === 'SELLER').length,
      active,
      inactive: members.length - active,
    };
  }, [members]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return members.filter((m) => {
      if (q && !m.name.toLowerCase().includes(q) && !m.email.toLowerCase().includes(q)) return false;
      if (roleFilter !== 'ALL' && m.role !== roleFilter) return false;
      if (statusFilter === 'ACTIVE' && !m.membershipActive) return false;
      if (statusFilter === 'INACTIVE' && m.membershipActive) return false;
      return true;
    });
  }, [members, search, roleFilter, statusFilter]);

  const resetAddForm = () => {
    setAddMode('existing');
    setUserQuery('');
    setUserResults([]);
    setSelectedUser(null);
    setSelectedRole('SELLER');
    setRegName('');
    setRegEmail('');
    setRegPhone('');
    setRegPassword('');
  };

  const confirmRegister = () => {
    if (!id) return;
    if (!regName.trim() || !regEmail.trim() || regPassword.length < 8) {
      Alert.alert('Missing fields', 'Name, email, and a password of at least 8 characters are required.');
      return;
    }
    if (!isValidPhone(regPhone)) {
      Alert.alert('Invalid phone', 'Enter a valid Ethiopian phone number (e.g. 0912345678 or +251911234567), or leave it empty.');
      return;
    }
    Alert.alert(
      'Register member?',
      `Create a new account for ${regName.trim()} (${regEmail.trim().toLowerCase()}) in ${shopName} as ${selectedRole}? They will set their own password on first login.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Register',
          onPress: async () => {
            setRegistering(true);
            try {
              await adminApi.registerMember(id, {
                name: regName.trim(),
                email: regEmail.trim().toLowerCase(),
                phone: regPhone.trim() === '' ? undefined : regPhone.trim(),
                password: regPassword,
                role: selectedRole,
              });
              setAddOpen(false);
              resetAddForm();
              await loadMembers();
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

  const confirmAdd = () => {
    if (!id || !selectedUser) return;
    Alert.alert(
      'Add member?',
      `Add ${selectedUser.name} (${selectedUser.email}) to ${shopName} as ${selectedRole}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Add',
          onPress: async () => {
            setAdding(true);
            try {
              await adminApi.addMember(id, selectedUser.id, selectedRole);
              setAddOpen(false);
              resetAddForm();
              await loadMembers();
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

  const changeRole = (m: AdminMember) => {
    if (!id) return;
    const next = m.role === 'OWNER' ? 'SELLER' : 'OWNER';
    Alert.alert(
      'Change role?',
      `Change ${m.name}'s role from ${m.role} to ${next}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Change',
          onPress: async () => {
            setBusyId(m.membershipId);
            try {
              await adminApi.updateMember(id, m.membershipId, { role: next });
              await loadMembers();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to update role');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const toggleActive = (m: AdminMember) => {
    if (!id) return;
    const next = !m.membershipActive;
    Alert.alert(
      next ? 'Activate membership?' : 'Deactivate membership?',
      `${next ? 'Activate' : 'Deactivate'} ${m.name}'s membership in ${shopName}? This does not change their account status.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: next ? 'Activate' : 'Deactivate',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            setBusyId(m.membershipId);
            try {
              await adminApi.updateMember(id, m.membershipId, { active: next });
              await loadMembers();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to update membership');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const removeMember = (m: AdminMember) => {
    if (!id) return;
    Alert.alert(
      'Remove member?',
      `Remove ${m.name} from ${shopName}? Their account and historical records are preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setBusyId(m.membershipId);
            try {
              await adminApi.removeMember(id, m.membershipId);
              await loadMembers();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to remove member');
            } finally {
              setBusyId(null);
            }
          },
        },
      ],
    );
  };

  const renderFilterChip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[
        styles.chip,
        { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary : colors.card },
      ]}
    >
      <Text style={[styles.chipText, { color: active ? '#fff' : colors.text }]}>{label}</Text>
    </Pressable>
  );

  const renderMember = ({ item }: { item: AdminMember }) => {
    const busy = busyId === item.membershipId;
    return (
      <Card style={styles.memberCard}>
        <View style={styles.memberHeader}>
          <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
            <Text style={styles.avatarText}>{initials(item.name)}</Text>
          </View>
          <View style={styles.memberInfo}>
            <Text style={[styles.memberName, { color: colors.text }]} numberOfLines={1}>
              {item.name}
            </Text>
            <Text style={[styles.memberEmail, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.email}
            </Text>
            <Text style={[styles.memberMeta, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.role} • Added {new Date(item.createdAt).toLocaleDateString()} • by {addedByLabel(item)}
            </Text>
          </View>
          <View style={styles.badges}>
            <View style={[styles.roleBadge, { backgroundColor: item.role === 'OWNER' ? colors.primary : colors.warning }]}>
              <Text style={styles.roleBadgeText}>{item.role}</Text>
            </View>
            <View style={[styles.roleBadge, { backgroundColor: item.membershipActive ? colors.success : colors.error }]}>
              <Text style={styles.roleBadgeText}>{item.membershipActive ? 'ACTIVE' : 'INACTIVE'}</Text>
            </View>
          </View>
        </View>
        {!item.userActive && (
          <Text style={[styles.accountNote, { color: colors.error }]}>User account is deactivated</Text>
        )}
        {busy ? (
          <ActivityIndicator size="small" color={colors.primary} style={styles.busy} />
        ) : (
          <View style={styles.actions}>
            <Pressable style={[styles.actionBtn, { borderColor: colors.border }]} onPress={() => changeRole(item)}>
              <Text style={[styles.actionText, { color: colors.primary }]}>Change role</Text>
            </Pressable>
            <Pressable style={[styles.actionBtn, { borderColor: colors.border }]} onPress={() => toggleActive(item)}>
              <Text style={[styles.actionText, { color: item.membershipActive ? colors.error : colors.success }]}>
                {item.membershipActive ? 'Deactivate' : 'Activate'}
              </Text>
            </Pressable>
            <Pressable style={[styles.actionBtn, { borderColor: colors.error }]} onPress={() => removeMember(item)}>
              <Text style={[styles.actionText, { color: colors.error }]}>Remove</Text>
            </Pressable>
          </View>
        )}
      </Card>
    );
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={loadMembers}>Tap to retry</Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.membershipId}
        renderItem={renderMember}
        contentContainerStyle={styles.list}
        ListHeaderComponent={
          <View>
            <Pressable onPress={() => router.back()} style={styles.backButton}>
              <SymbolView
                name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
                tintColor={colors.primary}
                size={20}
              />
              <Text style={[styles.backText, { color: colors.primary }]}>Shop Details</Text>
            </Pressable>
            <Text style={[styles.title, { color: colors.text }]}>Members</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {shopName} — {counts.total} member{counts.total === 1 ? '' : 's'}
            </Text>

            <View style={styles.countRow}>
              {[
                ['Owners', counts.owners],
                ['Sellers', counts.sellers],
                ['Active', counts.active],
                ['Inactive', counts.inactive],
              ].map(([label, value]) => (
                <View key={label as string} style={[styles.countCard, { backgroundColor: colors.card }]}>
                  <Text style={[styles.countValue, { color: colors.text }]}>{value}</Text>
                  <Text style={[styles.countLabel, { color: colors.textSecondary }]}>{label}</Text>
                </View>
              ))}
            </View>

            <TextInput
              style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Search by name or email"
              placeholderTextColor={colors.textSecondary}
              value={search}
              onChangeText={setSearch}
            />

            <View style={styles.filterRow}>
              {renderFilterChip('All', roleFilter === 'ALL', () => setRoleFilter('ALL'))}
              {renderFilterChip('Owners', roleFilter === 'OWNER', () => setRoleFilter('OWNER'))}
              {renderFilterChip('Sellers', roleFilter === 'SELLER', () => setRoleFilter('SELLER'))}
            </View>
            <View style={[styles.filterRow, { marginTop: 8 }]}>
              {renderFilterChip('Any status', statusFilter === 'ALL', () => setStatusFilter('ALL'))}
              {renderFilterChip('Active', statusFilter === 'ACTIVE', () => setStatusFilter('ACTIVE'))}
              {renderFilterChip('Inactive', statusFilter === 'INACTIVE', () => setStatusFilter('INACTIVE'))}
            </View>

            <Button
              title="Add Member"
              onPress={() => setAddOpen(true)}
              icon={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }}
              style={styles.addButton}
            />
          </View>
        }
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              {search || roleFilter !== 'ALL' || statusFilter !== 'ALL' ? 'No members match your filters' : 'No members in this shop'}
            </Text>
          </Card>
        }
      />

      <Modal visible={addOpen} animationType="slide" transparent onRequestClose={() => { setAddOpen(false); resetAddForm(); }}>
        <View style={styles.modalBackdrop}>
          <View style={[styles.modalCard, { backgroundColor: colors.background }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Add Member</Text>

            <View style={styles.modeRow}>
              {(['existing', 'register'] as const).map((mode) => (
                <Pressable
                  key={mode}
                  onPress={() => setAddMode(mode)}
                  style={[
                    styles.modeChip,
                    { borderColor: addMode === mode ? colors.primary : colors.border, backgroundColor: addMode === mode ? colors.primary : colors.card },
                  ]}
                >
                  <Text style={[styles.chipText, { color: addMode === mode ? '#fff' : colors.text }]}>
                    {mode === 'existing' ? 'Existing User' : 'Register New'}
                  </Text>
                </Pressable>
              ))}
            </View>

            {addMode === 'existing' ? (
              <>
                <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
                  Search for a registered user, then choose their role in {shopName}.
                </Text>

                <TextInput
                  style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                  placeholder="Search by name or email"
                  placeholderTextColor={colors.textSecondary}
                  value={userQuery}
                  onChangeText={searchUsers}
                  autoCapitalize="none"
                />

                {searchingUsers && <ActivityIndicator size="small" color={colors.primary} style={styles.busy} />}

                {!selectedUser && userResults.length > 0 && (
                  <ScrollView style={styles.results} keyboardShouldPersistTaps="handled">
                    {userResults.map((u) => (
                      <Pressable
                        key={u.id}
                        style={[styles.resultRow, { borderColor: colors.border }]}
                        onPress={() => setSelectedUser(u)}
                      >
                        <View style={[styles.avatar, { backgroundColor: colors.primary, width: 36, height: 36, borderRadius: 18 }]}>
                          <Text style={[styles.avatarText, { fontSize: 14 }]}>{initials(u.name)}</Text>
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={[styles.memberName, { color: colors.text }]} numberOfLines={1}>{u.name}</Text>
                          <Text style={[styles.memberEmail, { color: colors.textSecondary }]} numberOfLines={1}>{u.email}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </ScrollView>
                )}

                {selectedUser && (
                  <View style={[styles.selectedBox, { borderColor: colors.primary, backgroundColor: colors.card }]}>
                    <Text style={[styles.memberName, { color: colors.text }]}>{selectedUser.name}</Text>
                    <Text style={[styles.memberEmail, { color: colors.textSecondary }]}>{selectedUser.email}</Text>
                    <View style={styles.filterRow}>
                      {renderFilterChip('OWNER', selectedRole === 'OWNER', () => setSelectedRole('OWNER'))}
                      {renderFilterChip('SELLER', selectedRole === 'SELLER', () => setSelectedRole('SELLER'))}
                    </View>
                    <Pressable onPress={() => setSelectedUser(null)}>
                      <Text style={[styles.changeLink, { color: colors.primary }]}>Choose a different user</Text>
                    </Pressable>
                  </View>
                )}
              </>
            ) : (
              <>
                <Text style={[styles.modalSub, { color: colors.textSecondary }]}>
                  Create a new account and add them to {shopName}. They will set their own password on first login.
                </Text>
                <TextInput
                  style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                  placeholder="Full name"
                  placeholderTextColor={colors.textSecondary}
                  value={regName}
                  onChangeText={setRegName}
                  autoCapitalize="words"
                />
                <TextInput
                  style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                  placeholder="Email address"
                  placeholderTextColor={colors.textSecondary}
                  value={regEmail}
                  onChangeText={setRegEmail}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="email-address"
                />
                <TextInput
                  style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                  placeholder="Phone number (optional, e.g. 0912345678)"
                  placeholderTextColor={colors.textSecondary}
                  value={regPhone}
                  onChangeText={setRegPhone}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="phone-pad"
                />
                <TextInput
                  style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
                  placeholder="Initial password (min 8 characters)"
                  placeholderTextColor={colors.textSecondary}
                  value={regPassword}
                  onChangeText={setRegPassword}
                  secureTextEntry
                  autoCapitalize="none"
                />
                <View style={styles.filterRow}>
                  {renderFilterChip('OWNER', selectedRole === 'OWNER', () => setSelectedRole('OWNER'))}
                  {renderFilterChip('SELLER', selectedRole === 'SELLER', () => setSelectedRole('SELLER'))}
                </View>
              </>
            )}

            <View style={styles.modalActions}>
              <Button title="Cancel" variant="outline" onPress={() => { setAddOpen(false); resetAddForm(); }} style={{ flex: 1 }} />
              {addMode === 'existing' ? (
                <Button
                  title={adding ? 'Adding…' : 'Confirm Add'}
                  onPress={confirmAdd}
                  disabled={!selectedUser || adding}
                  style={{ flex: 1 }}
                />
              ) : (
                <Button
                  title={registering ? 'Registering…' : 'Register'}
                  onPress={confirmRegister}
                  disabled={registering}
                  style={{ flex: 1 }}
                />
              )}
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  list: { padding: 20, paddingBottom: 40 },
  backButton: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', marginBottom: 12, paddingVertical: 4 },
  backText: { fontSize: 15, fontWeight: '600', marginLeft: 2 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, marginTop: 4, marginBottom: 16 },
  countRow: { flexDirection: 'row', gap: 8, marginBottom: 16 },
  countCard: { flex: 1, borderRadius: 12, padding: 12, alignItems: 'center' },
  countValue: { fontSize: 20, fontWeight: '700' },
  countLabel: { fontSize: 11, marginTop: 4, textAlign: 'center' },
  searchInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 12,
  },
  modeRow: { flexDirection: 'row', gap: 8, marginBottom: 14 },
  modeChip: { flex: 1, borderWidth: 1, borderRadius: 16, paddingVertical: 9, alignItems: 'center' },
  filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
  chip: { borderWidth: 1, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7 },
  chipText: { fontSize: 13, fontWeight: '600' },
  addButton: { marginTop: 16, marginBottom: 8 },
  memberCard: { padding: 16, marginBottom: 12 },
  memberHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  avatarText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  memberInfo: { flex: 1, marginLeft: 12, minWidth: 0 },
  memberName: { fontSize: 16, fontWeight: '600' },
  memberEmail: { fontSize: 13, marginTop: 2 },
  memberMeta: { fontSize: 12, marginTop: 4 },
  badges: { alignItems: 'flex-end', gap: 4 },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  roleBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  accountNote: { fontSize: 12, marginTop: 8, fontWeight: '600' },
  busy: { marginTop: 8 },
  actions: { flexDirection: 'row', gap: 8, marginTop: 12 },
  actionBtn: { flex: 1, borderWidth: 1, borderRadius: 10, paddingVertical: 8, alignItems: 'center' },
  actionText: { fontSize: 13, fontWeight: '600' },
  emptyCard: { padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 15 },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
  modalBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%' },
  modalTitle: { fontSize: 20, fontWeight: '700' },
  modalSub: { fontSize: 13, marginTop: 4, marginBottom: 16 },
  results: { maxHeight: 240 },
  resultRow: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderRadius: 12, padding: 10, marginBottom: 8 },
  selectedBox: { borderWidth: 1, borderRadius: 12, padding: 14, marginTop: 8 },
  changeLink: { fontSize: 13, fontWeight: '600', marginTop: 10 },
  modalActions: { flexDirection: 'row', gap: 10, marginTop: 16 },
});
