import React, { useCallback, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  TextInput,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useAuth } from '@/src/contexts/AuthContext';
import { teamApi, TeamMember } from '@/src/services/api/teamApi';
import { Button, Card } from '@/src/components/common';

export default function TeamScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop, isOwner, user } = useAuth();

  const [members, setMembers] = useState<TeamMember[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const loadTeam = useCallback(async () => {
    if (!currentShop) return;
    try {
      setError(null);
      const data = await teamApi.getTeam(currentShop.id);
      setMembers(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load team');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [currentShop]);

  useFocusEffect(
    useCallback(() => {
      loadTeam();
    }, [loadTeam]),
  );

  const toggleActive = (member: TeamMember) => {
    if (!currentShop) return;
    const next = !(member.membershipActive && member.userActive);
    Alert.alert(
      next ? 'Activate Seller' : 'Deactivate Seller',
      `${next ? 'Activate' : 'Deactivate'} ${member.name}? ${next ? '' : 'They will no longer be able to log in or use the app.'}`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: next ? 'Activate' : 'Deactivate',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            setUpdatingId(member.userId);
            try {
              await teamApi.updateMember(currentShop.id, member.userId, { active: next });
              await loadTeam();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Update failed');
            } finally {
              setUpdatingId(null);
            }
          },
        },
      ],
    );
  };

  if (!isOwner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>Team</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Only shop owners can manage team members.
        </Text>
      </View>
    );
  }

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  const isActive = (m: TeamMember) => m.membershipActive && m.userActive;

  const addedByLabel = (m: TeamMember) => {
    if (!m.addedBy) return 'Unknown';
    if (m.addedBy.platformRole === 'SUPERADMIN') return `${m.addedBy.name} (Platform Admin)`;
    return m.addedBy.name;
  };

  const q = search.trim().toLowerCase();
  const filtered = q
    ? members.filter((m) => m.name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q))
    : members;
  const activeCount = members.filter(isActive).length;
  const sellerCount = members.filter((m) => m.role === 'SELLER').length;

  const removeMember = (member: TeamMember) => {
    if (!currentShop) return;
    Alert.alert(
      'Remove member?',
      `Remove ${member.name} from ${currentShop.name}? Their account and sales history are preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setUpdatingId(member.userId);
            try {
              await teamApi.removeMember(currentShop.id, member.userId);
              await loadTeam();
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Remove failed');
            } finally {
              setUpdatingId(null);
            }
          },
        },
      ],
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={filtered}
        keyExtractor={(item) => item.userId}
        contentContainerStyle={styles.list}
        refreshControl={
          <RefreshControl
            refreshing={isRefreshing}
            onRefresh={() => {
              setIsRefreshing(true);
              loadTeam();
            }}
            tintColor={colors.primary}
          />
        }
        ListHeaderComponent={
          <View>
            <Text style={[styles.title, { color: colors.text }]}>Members</Text>
            <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
              {currentShop?.name ?? 'Shop'} — {members.length} member{members.length === 1 ? '' : 's'}
              {' '}• {sellerCount} seller{sellerCount === 1 ? '' : 's'} • {activeCount} active
            </Text>
            <TextInput
              style={[styles.searchInput, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
              placeholder="Search by name or email"
              placeholderTextColor={colors.textSecondary}
              value={search}
              onChangeText={setSearch}
            />
            {error && (
              <Card style={styles.errorCard}>
                <Text style={{ color: colors.error }}>{error}</Text>
              </Card>
            )}
            <Button
              title="Add Existing User"
              onPress={() => router.push('/team/add')}
              variant="outline"
              icon={{ ios: 'person.badge.plus', android: 'person_search', web: 'person_search' }}
              style={styles.addButton}
            />
            <Button
              title="Create Seller Account"
              onPress={() => router.push('/team/new')}
              icon={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }}
              style={styles.addButton}
            />
          </View>
        }
        renderItem={({ item }) => (
          <Card style={styles.memberCard}>
            <View style={styles.memberHeader}>
              <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
                <Text style={styles.avatarText}>{item.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.memberInfo}>
                <Text style={[styles.memberName, { color: colors.text }]}>{item.name}</Text>
                <Text style={[styles.memberEmail, { color: colors.textSecondary }]}>{item.email}</Text>
                <Text style={[styles.memberMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.role} • Added {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'} • by {addedByLabel(item)}
                </Text>
              </View>
              <View style={styles.badges}>
                <View style={[styles.roleBadge, { backgroundColor: item.role === 'OWNER' ? colors.primary : colors.warning }]}>
                  <Text style={styles.roleBadgeText}>{item.role}</Text>
                </View>
                {!isActive(item) && (
                  <View style={[styles.roleBadge, { backgroundColor: colors.error }]}>
                    <Text style={styles.roleBadgeText}>INACTIVE</Text>
                  </View>
                )}
                {item.mustChangePassword && isActive(item) && (
                  <View style={[styles.roleBadge, { backgroundColor: colors.warning }]}>
                    <Text style={styles.roleBadgeText}>PWD PENDING</Text>
                  </View>
                )}
              </View>
            </View>
            {item.role === 'SELLER' && item.userId !== user?.id && (
              <TouchableOpacity
                style={[styles.toggleButton, { borderColor: isActive(item) ? colors.error : colors.primary }]}
                onPress={() => toggleActive(item)}
                disabled={updatingId === item.userId}
              >
                {updatingId === item.userId ? (
                  <ActivityIndicator size="small" color={colors.primary} />
                ) : (
                  <>
                    <SymbolView
                      name={isActive(item)
                        ? { ios: 'person.crop.circle.badge.xmark', android: 'person_off', web: 'person_off' }
                        : { ios: 'person.crop.circle.badge.checkmark', android: 'person', web: 'person' }}
                      tintColor={isActive(item) ? colors.error : colors.primary}
                      size={18}
                    />
                    <Text style={[styles.toggleText, { color: isActive(item) ? colors.error : colors.primary }]}>
                      {isActive(item) ? 'Deactivate' : 'Activate'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
            {item.role === 'SELLER' && (
              <TouchableOpacity
                style={[styles.removeButton, { borderColor: colors.error }]}
                onPress={() => removeMember(item)}
                disabled={updatingId === item.userId}
              >
                <Text style={[styles.toggleText, { color: colors.error }]}>Remove from shop</Text>
              </TouchableOpacity>
            )}
          </Card>
        )}
        ListEmptyComponent={
          <Card style={styles.emptyCard}>
            <SymbolView
              name={{ ios: 'person.2', android: 'group', web: 'group' }}
              tintColor={colors.textSecondary}
              size={48}
            />
            <Text style={[styles.emptyText, { color: colors.text }]}>No team members</Text>
          </Card>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  list: { padding: 20 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, marginTop: 4, marginBottom: 20 },
  errorCard: { padding: 12, marginBottom: 12 },
  addButton: { marginBottom: 8 },
  memberCard: { padding: 16, marginBottom: 12 },
  memberHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontSize: 18, fontWeight: '700' },
  memberInfo: { flex: 1, marginLeft: 12 },
  memberName: { fontSize: 16, fontWeight: '600' },
  memberEmail: { fontSize: 13, marginTop: 2 },
  memberMeta: { fontSize: 12, marginTop: 3 },
  searchInput: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 12,
    marginTop: 12,
  },
  badges: { flexDirection: 'row', gap: 6 },
  roleBadge: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  roleBadgeText: { color: '#fff', fontSize: 10, fontWeight: '700' },
  toggleButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 12,
    gap: 6,
  },
  toggleText: { fontSize: 14, fontWeight: '600' },
  removeButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 10,
    marginTop: 8,
  },
  emptyCard: { padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 16, fontWeight: '600', marginTop: 12 },
});
