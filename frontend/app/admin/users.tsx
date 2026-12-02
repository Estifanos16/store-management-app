import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminUser } from '@/src/services/api/adminApi';
import { useAuth } from '@/src/contexts/AuthContext';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

const PAGE_SIZE = 20;
const ROLE_FILTERS = [
  { key: '', label: 'All' },
  { key: 'OWNER', label: 'Owners' },
  { key: 'SELLER', label: 'Sellers' },
  { key: 'SUPERADMIN', label: 'Admins' },
] as const;

type RoleFilter = (typeof ROLE_FILTERS)[number]['key'];

export default function AdminUsersScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  // Debounce search input before hitting the API.
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 400);
    return () => clearTimeout(timer);
  }, [search]);

  const loadUsers = useCallback(async (targetPage: number) => {
    try {
      setError(null);
      const data = await adminApi.getUsers({
        page: targetPage,
        pageSize: PAGE_SIZE,
        q: debouncedSearch || undefined,
        role: (roleFilter || undefined) as 'OWNER' | 'SELLER' | 'SUPERADMIN' | undefined,
      });
      setUsers(data.users);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [debouncedSearch, roleFilter]);

  useEffect(() => {
    const timer = setTimeout(() => loadUsers(1), 0);
    return () => clearTimeout(timer);
  }, [loadUsers]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadUsers(page);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleToggleActive = (target: AdminUser) => {
    const next = !target.active;
    if (target.id === currentUser?.id && !next) {
      Alert.alert('Not allowed', 'You cannot deactivate your own account.');
      return;
    }
    Alert.alert(
      next ? 'Activate user?' : 'Deactivate user?',
      next
        ? `Reactivate ${target.name}? They will be able to log in again.`
        : `Deactivate ${target.name}? They will be logged out and unable to sign in until reactivated.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: next ? 'Activate' : 'Deactivate',
          style: next ? 'default' : 'destructive',
          onPress: async () => {
            setUpdatingId(target.id);
            try {
              await adminApi.updateUserStatus(target.id, next);
              await loadUsers(page);
            } catch (err) {
              Alert.alert('Error', err instanceof Error ? err.message : 'Failed to update user');
            } finally {
              setUpdatingId(null);
            }
          },
        },
      ],
    );
  };

  const renderUser = ({ item }: { item: AdminUser }) => {
    const isSelf = item.id === currentUser?.id;
    const membershipLabel =
      item.platformRole === 'SUPERADMIN'
        ? 'Platform Admin'
        : item.memberships
            .map((m) => `${m.role === 'OWNER' ? 'Owner' : 'Seller'} @ ${m.shop?.name ?? 'Unknown shop'}`)
            .join(', ') || 'No shop membership';

    return (
      <Card style={styles.userCard}>
        <View style={styles.userHeader}>
          <View style={styles.userInfo}>
            <Text style={[styles.userName, { color: colors.text }]}>
              {item.name}
              {isSelf ? ' (you)' : ''}
            </Text>
            <Text style={[styles.userEmail, { color: colors.textSecondary }]}>{item.email}</Text>
          </View>
          <View style={styles.badges}>
            {item.platformRole === 'SUPERADMIN' && (
              <View style={[styles.badge, { backgroundColor: colors.primary }]}>
                <Text style={styles.badgeText}>ADMIN</Text>
              </View>
            )}
            <View
              style={[
                styles.statusPill,
                { backgroundColor: item.active ? colors.success : colors.textSecondary },
              ]}
            >
              <Text style={styles.statusPillText}>{item.active ? 'Active' : 'Inactive'}</Text>
            </View>
          </View>
        </View>
        <Text style={[styles.membership, { color: colors.textSecondary }]} numberOfLines={2}>
          {membershipLabel}
        </Text>
        {item.mustChangePassword && (
          <Text style={[styles.pwdPending, { color: colors.warningText }]}>Password change pending</Text>
        )}
        <View style={styles.userActions}>
          <Button
            title={item.active ? 'Deactivate' : 'Activate'}
            onPress={() => handleToggleActive(item)}
            variant={item.active ? 'outline' : 'primary'}
            disabled={updatingId === item.id || (isSelf && item.active)}
            style={styles.actionButton}
          />
        </View>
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

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Users</Text>
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search name or email..."
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />
        <View style={styles.filters}>
          {ROLE_FILTERS.map((f) => (
            <TouchableOpacity
              key={f.key}
              style={[
                styles.filterChip,
                {
                  backgroundColor: roleFilter === f.key ? colors.primary : colors.card,
                  borderColor: colors.border,
                },
              ]}
              onPress={() => setRoleFilter(f.key)}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: roleFilter === f.key ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                {f.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={() => loadUsers(page)}>
            Tap to retry
          </Text>
        </View>
      ) : (
        <FlatList
          data={users}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'person.2', android: 'group', web: 'group' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No users found</Text>
            </View>
          }
          renderItem={renderUser}
          ListFooterComponent={
            totalPages > 1 ? (
              <View style={styles.pagination}>
                <Button
                  title="Previous"
                  onPress={() => loadUsers(page - 1)}
                  variant="outline"
                  disabled={page <= 1}
                  style={styles.pageButton}
                />
                <Text style={[styles.pageText, { color: colors.textSecondary }]}>
                  {page} / {totalPages}
                </Text>
                <Button
                  title="Next"
                  onPress={() => loadUsers(page + 1)}
                  variant="outline"
                  disabled={page >= totalPages}
                  style={styles.pageButton}
                />
              </View>
            ) : undefined
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5, marginBottom: 12 },
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 12,
  },
  filters: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  filterChip: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 6,
  },
  filterText: { fontSize: 13, fontWeight: '600' },
  listContent: { padding: 20, paddingTop: 8 },
  userCard: { marginBottom: 12 },
  userHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  userInfo: { flex: 1, marginRight: 8 },
  userName: { fontSize: 16, fontWeight: '700' },
  userEmail: { fontSize: 13, marginTop: 2 },
  badges: { flexDirection: 'row', gap: 6, alignItems: 'center' },
  badge: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  badgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  statusPill: { borderRadius: 12, paddingHorizontal: 10, paddingVertical: 4 },
  statusPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  membership: { fontSize: 13, marginTop: 8 },
  pwdPending: { fontSize: 12, fontWeight: '600', marginTop: 4 },
  userActions: { marginTop: 10, alignItems: 'flex-end' },
  actionButton: { minHeight: 40, paddingVertical: 8, paddingHorizontal: 16 },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  pageButton: { minHeight: 40, paddingVertical: 8, paddingHorizontal: 16 },
  pageText: { fontSize: 14, fontWeight: '600' },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
