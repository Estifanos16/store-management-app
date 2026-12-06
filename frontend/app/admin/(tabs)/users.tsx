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
  Modal,
  Pressable,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { useRouter } from 'expo-router';
import { adminApi, AdminUser } from '@/src/services/api/adminApi';
import { useAuth } from '@/src/contexts/AuthContext';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

const PAGE_SIZE = 20;

interface FilterOption {
  key: string;
  label: string;
}

const ROLE_OPTIONS: FilterOption[] = [
  { key: '', label: 'All Roles' },
  { key: 'SUPERADMIN', label: 'Super Admin' },
  { key: 'OWNER', label: 'Owner' },
  { key: 'SELLER', label: 'Seller' },
];

const STATUS_OPTIONS: FilterOption[] = [
  { key: 'all', label: 'All Statuses' },
  { key: 'active', label: 'Active' },
  { key: 'suspended', label: 'Suspended' },
  { key: 'archived', label: 'Archived' },
];

const VERIFIED_OPTIONS: FilterOption[] = [
  { key: '', label: 'All Verification' },
  { key: 'verified', label: 'Verified' },
  { key: 'unverified', label: 'Unverified' },
];

type Theme = (typeof Colors)[keyof typeof Colors];

// Compact dropdown selector shared by all three directory filters. Shows a
// small field caption plus the selected option; tapping opens a modal list.
function FilterSelect({
  caption,
  options,
  value,
  onSelect,
  colors,
}: {
  caption: string;
  options: FilterOption[];
  value: string;
  onSelect: (key: string) => void;
  colors: Theme;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.key === value) ?? options[0];

  return (
    <>
      <TouchableOpacity
        style={[styles.selectButton, { backgroundColor: colors.card, borderColor: colors.border }]}
        onPress={() => setOpen(true)}
        activeOpacity={0.7}
      >
        <Text style={[styles.selectCaption, { color: colors.textSecondary }]} numberOfLines={1}>
          {caption}
        </Text>
        <View style={styles.selectValueRow}>
          <Text style={[styles.selectValue, { color: colors.text }]} numberOfLines={1}>
            {selected.label}
          </Text>
          <SymbolView
            name={{ ios: 'chevron.down', android: 'keyboard_arrow_down', web: 'keyboard_arrow_down' }}
            tintColor={colors.textSecondary}
            size={14}
          />
        </View>
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.modalBackdrop} onPress={() => setOpen(false)}>
          <View style={[styles.modalCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>{caption}</Text>
            {options.map((option) => {
              const isSelected = option.key === value;
              return (
                <TouchableOpacity
                  key={option.key || 'all'}
                  style={[
                    styles.modalOption,
                    isSelected && { backgroundColor: colors.primary + '22' },
                  ]}
                  onPress={() => {
                    onSelect(option.key);
                    setOpen(false);
                  }}
                >
                  <Text
                    style={[
                      styles.modalOptionText,
                      { color: isSelected ? colors.primary : colors.text },
                    ]}
                  >
                    {option.label}
                  </Text>
                  {isSelected && (
                    <SymbolView
                      name={{ ios: 'checkmark', android: 'check', web: 'check' }}
                      tintColor={colors.primary}
                      size={16}
                    />
                  )}
                </TouchableOpacity>
              );
            })}
          </View>
        </Pressable>
      </Modal>
    </>
  );
}

// Distinct role labels across all memberships — a user can be OWNER in one
// shop and SELLER in another, so never collapse to a single global role.
const roleSummary = (user: AdminUser) => {
  if (user.platformRole === 'SUPERADMIN') return 'Super Admin';
  const roles = new Set(user.memberships.map((m) => (m.role === 'OWNER' ? 'Owner' : 'Seller')));
  if (roles.size === 0) return 'No shop role';
  return Array.from(roles).join(' · ');
};

// Mini "role sign" shown above the name, mirroring the shop icon used on the
// shops screen. Each role gets a distinct icon AND color so OWNER, SELLER,
// and users holding both are unmistakable at a glance.
const roleSign = (user: AdminUser, colors: Theme) => {
  if (user.platformRole === 'SUPERADMIN') {
    return {
      name: { ios: 'person.badge.shield.checkmark', android: 'admin_panel_settings', web: 'admin_panel_settings' } as const,
      bg: colors.primary + '22',
      fg: colors.primary,
    };
  }
  const roles = new Set(user.memberships.map((m) => m.role));
  if (roles.has('OWNER') && roles.has('SELLER')) {
    return {
      name: { ios: 'person.2', android: 'group', web: 'group' } as const,
      bg: colors.infoBg,
      fg: colors.info,
    };
  }
  if (roles.has('OWNER')) {
    return {
      name: { ios: 'key', android: 'key', web: 'key' } as const,
      bg: colors.warningBg,
      fg: colors.warning,
    };
  }
  if (roles.has('SELLER')) {
    return {
      name: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' } as const,
      bg: colors.successBg,
      fg: colors.success,
    };
  }
  return {
    name: { ios: 'person', android: 'person', web: 'person' } as const,
    bg: colors.neutralBg,
    fg: colors.neutral,
  };
};

export default function AdminUsersScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { user: currentUser } = useAuth();

  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [verifiedFilter, setVerifiedFilter] = useState('');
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
        status: statusFilter as 'all' | 'active' | 'suspended' | 'archived',
        verified: (verifiedFilter || undefined) as 'verified' | 'unverified' | undefined,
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
  }, [debouncedSearch, roleFilter, statusFilter, verifiedFilter]);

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
    if (target.archivedAt) {
      // Archived accounts must be restored before activation is meaningful.
      router.push({ pathname: '/admin/users/[id]', params: { id: target.id } });
      return;
    }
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
    const archived = Boolean(item.archivedAt);
    const accountActive = item.active && !archived;
    const statusStyle = archived
      ? { bg: colors.neutralBg, fg: colors.neutralText, label: 'Archived' }
      : item.active
        ? { bg: colors.successBg, fg: colors.successText, label: 'Active' }
        : { bg: colors.errorBg, fg: colors.errorText, label: 'Suspended' };
    const sign = roleSign(item, colors);

    return (
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => router.push({ pathname: '/admin/users/[id]', params: { id: item.id } })}
      >
        <Card style={styles.userCard}>
          <View style={styles.userHeader}>
            <View style={styles.userHeaderLeft}>
              <View style={[styles.roleBadge, { backgroundColor: sign.bg }]}>
                <SymbolView name={sign.name} tintColor={sign.fg} size={20} />
              </View>
              <View style={styles.userInfo}>
                <Text style={[styles.userName, { color: colors.text }]}>
                  {item.name}
                  {isSelf ? ' (you)' : ''}
                </Text>
                <Text style={[styles.userRoles, { color: colors.textSecondary }]} numberOfLines={1}>
                  {roleSummary(item)} · {item.membershipCount ?? item.memberships.length} shop
                  {(item.membershipCount ?? item.memberships.length) === 1 ? '' : 's'}
                </Text>
              </View>
            </View>
            <View style={[styles.statusChip, { backgroundColor: statusStyle.bg }]}>
              <Text style={[styles.statusChipText, { color: statusStyle.fg }]}>{statusStyle.label}</Text>
            </View>
          </View>
          <View style={styles.userActions}>
            <Button
              title={accountActive ? 'Deactivate' : archived ? 'Archived' : 'Activate'}
              onPress={() => handleToggleActive(item)}
              variant={accountActive ? 'outline' : 'primary'}
              disabled={updatingId === item.id || archived || (isSelf && accountActive)}
              style={styles.actionButton}
            />
          </View>
        </Card>
      </TouchableOpacity>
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
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search name, email, or phone..."
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />
        <View style={styles.filtersRow}>
          <FilterSelect
            caption="ROLE"
            options={ROLE_OPTIONS}
            value={roleFilter}
            onSelect={setRoleFilter}
            colors={colors}
          />
          <FilterSelect
            caption="STATUS"
            options={STATUS_OPTIONS}
            value={statusFilter}
            onSelect={setStatusFilter}
            colors={colors}
          />
          <FilterSelect
            caption="VERIFY"
            options={VERIFIED_OPTIONS}
            value={verifiedFilter}
            onSelect={setVerifiedFilter}
            colors={colors}
          />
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
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 12,
  },
  filtersRow: { flexDirection: 'row', gap: 8 },
  selectButton: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  selectCaption: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5, marginBottom: 2 },
  selectValueRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 4 },
  selectValue: { fontSize: 13, fontWeight: '600', flexShrink: 1 },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    padding: 32,
  },
  modalCard: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 12,
  },
  modalTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.5, marginBottom: 8, marginLeft: 4 },
  modalOption: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderRadius: 10,
  },
  modalOptionText: { fontSize: 15, fontWeight: '600' },
  listContent: { padding: 20, paddingTop: 8 },
  userCard: { marginBottom: 6, padding: 10 },
  userHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  userHeaderLeft: { flexDirection: 'row', alignItems: 'center', flex: 1, marginRight: 8 },
  roleBadge: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  userInfo: { flex: 1 },
  userName: { fontSize: 15, fontWeight: '700' },
  userRoles: { fontSize: 12, marginTop: 1 },
  statusChip: {
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  statusChipText: { fontSize: 10, fontWeight: '700' },
  userActions: { marginTop: 8, alignItems: 'flex-end' },
  actionButton: { minHeight: 34, paddingVertical: 6, paddingHorizontal: 12 },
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
