import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Pressable,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import {
  adminApi,
  AdminUserDetail,
  AdminUserMembership,
} from '@/src/services/api/adminApi';
import { useAuth } from '@/src/contexts/AuthContext';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : '—';

const formatDay = (value?: string | null) =>
  value ? new Date(value).toLocaleDateString() : '—';

const accountStatusLabel = (archivedAt?: string | null, active?: boolean) =>
  archivedAt ? 'Archived' : active ? 'Active' : 'Suspended';

type Theme = (typeof Colors)[keyof typeof Colors];

// Same role-sign mapping as the directory list: distinct icon + color per role.
const roleSign = (user: AdminUserDetail['user'], colors: Theme) => {
  if (user.platformRole === 'SUPERADMIN') {
    return {
      name: { ios: 'person.badge.shield.checkmark', android: 'admin_panel_settings', web: 'admin_panel_settings' } as const,
      bg: colors.primary + '22',
      fg: colors.primary,
    };
  }
  const roles = new Set((user.memberships ?? []).map((m) => m.role));
  if (roles.has('OWNER') && roles.has('SELLER')) {
    return { name: { ios: 'person.2', android: 'group', web: 'group' } as const, bg: colors.infoBg, fg: colors.info };
  }
  if (roles.has('OWNER')) {
    return { name: { ios: 'key', android: 'key', web: 'key' } as const, bg: colors.warningBg, fg: colors.warning };
  }
  if (roles.has('SELLER')) {
    return { name: { ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' } as const, bg: colors.successBg, fg: colors.success };
  }
  return { name: { ios: 'person', android: 'person', web: 'person' } as const, bg: colors.neutralBg, fg: colors.neutral };
};

const roleSummary = (user: AdminUserDetail['user']) => {
  if (user.platformRole === 'SUPERADMIN') return 'Super Admin';
  const roles = new Set((user.memberships ?? []).map((m) => (m.role === 'OWNER' ? 'Owner' : 'Seller')));
  if (roles.size === 0) return 'No shop role';
  return Array.from(roles).join(' · ');
};

export default function AdminUserDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user: currentUser } = useAuth();

  const [detail, setDetail] = useState<AdminUserDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [membershipBusyId, setMembershipBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      setDetail(await adminApi.getUserDetail(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load user');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const run = async (fn: () => Promise<unknown>, failure: string) => {
    setBusy(true);
    try {
      await fn();
      await load();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : failure);
    } finally {
      setBusy(false);
    }
  };

  const confirm = (title: string, message: string, action: () => void, destructive = true) => {
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Confirm', style: destructive ? 'destructive' : 'default', onPress: action },
    ]);
  };

  const backLink = (
    <Pressable onPress={() => router.back()} style={styles.backLink}>
      <SymbolView
        name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
        tintColor={colors.primary}
        size={20}
      />
      <Text style={[styles.backText, { color: colors.primary }]}>Users</Text>
    </Pressable>
  );

  const handleAccountStatus = () => {
    if (!detail) return;
    const { user } = detail;
    const next = !(user.active && !user.archivedAt);
    if (user.id === currentUser?.id && user.active && !user.archivedAt) {
      Alert.alert('Not allowed', 'You cannot deactivate your own account.');
      return;
    }
    confirm(
      next ? 'Activate account?' : 'Deactivate account?',
      next
        ? `Reactivate ${user.name}? They will be able to log in again. Shop memberships are not changed.`
        : `Deactivate ${user.name}? This blocks their access across ALL shops. Memberships and history are preserved.`,
      () =>
        run(
          () => adminApi.updateUserStatus(user.id, next),
          'Failed to update account',
        ),
      !next,
    );
  };

  const handleArchive = () => {
    if (!detail) return;
    const { user } = detail;
    const archive = !user.archivedAt;
    if (user.id === currentUser?.id && archive) {
      Alert.alert('Not allowed', 'You cannot archive your own account.');
      return;
    }
    confirm(
      archive ? 'Archive user?' : 'Restore user?',
      archive
        ? `Archive ${user.name}? They lose access everywhere but all data is preserved and the account can be restored later.`
        : `Restore ${user.name}? Their archived flag will be removed. If the account is also suspended, reactivate it separately.`,
      () => run(() => adminApi.setUserArchived(user.id, archive), 'Failed to update archive status'),
      archive,
    );
  };

  const handleMembershipToggle = (m: AdminUserMembership) => {
    confirm(
      m.active ? 'Deactivate membership?' : 'Activate membership?',
      m.active
        ? `Deactivate ${detail?.user.name ?? 'this user'}'s ${m.role.toLowerCase()} membership in ${m.shop.name}? Other shops are unaffected.`
        : `Activate ${detail?.user.name ?? 'this user'}'s ${m.role.toLowerCase()} membership in ${m.shop.name}?`,
      () =>
        membershipAction(m, () => adminApi.updateMember(m.shopId, m.membershipId, { active: !m.active })),
      m.active,
    );
  };

  const handleRoleChange = (m: AdminUserMembership) => {
    const nextRole = m.role === 'OWNER' ? 'SELLER' : 'OWNER';
    confirm(
      'Change role?',
      `Change ${detail?.user.name ?? 'this user'}'s role in ${m.shop.name} from ${m.role} to ${nextRole}? Only this shop is affected.`,
      () => membershipAction(m, () => adminApi.updateMember(m.shopId, m.membershipId, { role: nextRole })),
      true,
    );
  };

  const handleRemoveMembership = (m: AdminUserMembership) => {
    confirm(
      'Remove member?',
      `Remove ${detail?.user.name ?? 'this user'} from ${m.shop.name}? Their account and other shop memberships are preserved.`,
      () => membershipAction(m, () => adminApi.removeMember(m.shopId, m.membershipId)),
      true,
    );
  };

  const membershipAction = async (m: AdminUserMembership, fn: () => Promise<unknown>) => {
    setMembershipBusyId(m.membershipId);
    try {
      await fn();
      await load();
    } catch (err) {
      Alert.alert('Error', err instanceof Error ? err.message : 'Membership update failed');
    } finally {
      setMembershipBusyId(null);
    }
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.pagePad}>{backLink}</View>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  if (error || !detail) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.pagePad}>{backLink}</View>
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error ?? 'User not found'}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={load}>
            Tap to retry
          </Text>
        </View>
      </View>
    );
  }

  const { user, memberships, activity } = detail;
  const isSelf = user.id === currentUser?.id;
  const accountActive = user.active && !user.archivedAt;
  const statusBg = user.archivedAt ? colors.neutralBg : user.active ? colors.successBg : colors.errorBg;
  const statusFg = user.archivedAt ? colors.neutralText : user.active ? colors.successText : colors.errorText;
  const sign = roleSign(user, colors);

  const detailRow = (label: string, value: React.ReactNode) => (
    <View style={styles.row} key={label}>
      <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.rowValue, { color: colors.text }]}>{value}</Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={() => { setIsRefreshing(true); load(); }} />}
      >
        {backLink}

        {/* Profile header: role sign + identity + account status */}
        <View style={styles.profileHeader}>
          <View style={[styles.roleBadge, { backgroundColor: sign.bg }]}>
            <SymbolView name={sign.name} tintColor={sign.fg} size={22} />
          </View>
          <View style={styles.profileInfo}>
            <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
              {user.name}
              {isSelf ? ' (you)' : ''}
            </Text>
            <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1}>
              {user.email}
            </Text>
            <Text style={[styles.profileRoles, { color: colors.textSecondary }]} numberOfLines={1}>
              {roleSummary(user)} · {user.memberships?.length ?? memberships.length} shop
              {(user.memberships?.length ?? memberships.length) === 1 ? '' : 's'}
            </Text>
          </View>
          <View style={[styles.statusChip, { backgroundColor: statusBg }]}>
            <Text style={[styles.statusChipText, { color: statusFg }]}>
              {accountStatusLabel(user.archivedAt, user.active)}
            </Text>
          </View>
        </View>
        {user.platformRole === 'SUPERADMIN' && (
          <View style={[styles.adminTag, { backgroundColor: colors.primary }]}>
            <Text style={styles.adminTagText}>PLATFORM ADMIN</Text>
          </View>
        )}

        {/* Structured details */}
        <Card style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Details</Text>
          {detailRow('Phone', user.phone ?? '—')}
          {detailRow('User ID', <Text selectable style={[styles.monoValue, { color: colors.text }]}>{user.id}</Text>)}
          {detailRow('Registered', formatDay(user.createdAt))}
          {detailRow('Last updated', formatDay(user.updatedAt))}
          {detailRow(
            'Email verification',
            user.emailVerifiedAt ? `Verified ${formatDay(user.emailVerifiedAt)}` : 'Unverified',
          )}
          {detailRow(
            'Phone verification',
            user.phone && user.phoneVerifiedAt ? `Verified ${formatDay(user.phoneVerifiedAt)}` : 'Unverified',
          )}
          {user.mustChangePassword && (
            <Text style={[styles.pwdPending, { color: colors.warningText }]}>Password change pending</Text>
          )}
        </Card>

        {/* Account-level actions — compact, side by side */}
        <Card style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Account actions</Text>
          <Text style={[styles.hint, { color: colors.textSecondary }]}>
            Applies to every shop. Shop-specific control is under memberships below.
          </Text>
          <View style={styles.actionRow}>
            <Button
              title={accountActive ? 'Deactivate' : 'Activate'}
              onPress={handleAccountStatus}
              variant={accountActive ? 'outline' : 'primary'}
              disabled={busy || (isSelf && accountActive)}
              style={styles.actionButton}
            />
            <Button
              title={user.archivedAt ? 'Restore' : 'Archive'}
              onPress={handleArchive}
              variant="outline"
              disabled={busy || (isSelf && !user.archivedAt)}
              style={styles.actionButton}
            />
          </View>
        </Card>

        {/* Shop memberships */}
        <Card style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Shop memberships ({memberships.length})
          </Text>
          {memberships.length === 0 && (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>No shop memberships.</Text>
          )}
          {memberships.map((m) => {
            const mBusy = membershipBusyId === m.membershipId;
            const shopSuspended = m.shop.status !== 'ACTIVE';
            return (
              <View key={m.membershipId} style={[styles.memberRow, { borderColor: colors.border }]}>
                <View style={styles.memberInfo}>
                  <Text style={[styles.memberShop, { color: colors.text }]}>{m.shop.name}</Text>
                  <Text style={[styles.memberMeta, { color: colors.textSecondary }]}>
                    {m.role} · {m.active ? 'Membership active' : 'Membership inactive'}
                    {shopSuspended ? ' · Shop suspended' : ''}
                  </Text>
                  <Text style={[styles.memberMeta, { color: colors.textSecondary }]}>
                    Added {formatDate(m.createdAt)}
                    {m.addedBy ? ` by ${m.addedBy.name}` : ''}
                  </Text>
                </View>
                <View style={styles.memberBadges}>
                  <View style={[styles.miniPill, { backgroundColor: m.active ? colors.successBg : colors.neutralBg }]}>
                    <Text style={[styles.miniPillText, { color: m.active ? colors.successText : colors.neutralText }]}>
                      {m.active ? 'Active' : 'Inactive'}
                    </Text>
                  </View>
                  {m.role === 'OWNER' && (
                    <View style={[styles.miniPill, { backgroundColor: colors.primary }]}>
                      <Text style={styles.miniPillText}>OWNER</Text>
                    </View>
                  )}
                </View>
                <View style={styles.memberActions}>
                  <Button
                    title={m.active ? 'Deactivate' : 'Activate'}
                    onPress={() => handleMembershipToggle(m)}
                    variant={m.active ? 'outline' : 'primary'}
                    disabled={mBusy || busy}
                    style={styles.smallButton}
                  />
                  <Button
                    title={m.role === 'OWNER' ? 'Make seller' : 'Make owner'}
                    onPress={() => handleRoleChange(m)}
                    variant="outline"
                    disabled={mBusy || busy}
                    style={styles.smallButton}
                  />
                  <Button
                    title="Remove"
                    onPress={() => handleRemoveMembership(m)}
                    variant="outline"
                    disabled={mBusy || busy}
                    style={styles.smallButton}
                  />
                </View>
              </View>
            );
          })}
        </Card>

        {/* Recent activity */}
        <Card style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent activity</Text>
          {activity.length === 0 && (
            <Text style={[styles.hint, { color: colors.textSecondary }]}>No recorded activity.</Text>
          )}
          {activity.map((log) => (
            <View key={log.id} style={[styles.activityRow, { borderColor: colors.border }]}>
              <Text style={[styles.activityAction, { color: colors.text }]}>{log.action}</Text>
              <Text style={[styles.memberMeta, { color: colors.textSecondary }]}>
                {log.actorEmail ?? 'system'} · {formatDate(log.createdAt)}
              </Text>
            </View>
          ))}
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  pagePad: { paddingHorizontal: 20, paddingTop: 12 },
  loading: { flex: 1, justifyContent: 'center' },
  backLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', paddingVertical: 4 },
  backText: { fontSize: 15, fontWeight: '600', marginLeft: 2 },
  content: { padding: 20, paddingTop: 4, paddingBottom: 40 },
  profileHeader: { flexDirection: 'row', alignItems: 'center', marginTop: 8, marginBottom: 4 },
  roleBadge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  profileInfo: { flex: 1, marginRight: 8 },
  profileName: { fontSize: 20, fontWeight: '700' },
  profileEmail: { fontSize: 13, marginTop: 1 },
  profileRoles: { fontSize: 12, marginTop: 2 },
  statusChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4 },
  statusChipText: { fontSize: 11, fontWeight: '700' },
  adminTag: { alignSelf: 'flex-start', borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3, marginBottom: 8 },
  adminTagText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  section: { marginBottom: 14 },
  sectionTitle: { fontSize: 16, fontWeight: '700', marginBottom: 4 },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 7,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(128,128,128,0.2)',
  },
  rowLabel: { fontSize: 13, fontWeight: '600', marginRight: 12 },
  rowValue: { fontSize: 13, flexShrink: 1, textAlign: 'right' },
  monoValue: { fontSize: 11 },
  hint: { fontSize: 12, marginTop: 2, marginBottom: 8 },
  pwdPending: { fontSize: 12, fontWeight: '600', marginTop: 8 },
  actionRow: { flexDirection: 'row', gap: 10 },
  actionButton: { flex: 1, minHeight: 38, paddingVertical: 8, paddingHorizontal: 10 },
  memberRow: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: 10,
    marginTop: 10,
  },
  memberInfo: { marginBottom: 8 },
  memberShop: { fontSize: 14, fontWeight: '700' },
  memberMeta: { fontSize: 11, marginTop: 2 },
  memberBadges: { flexDirection: 'row', gap: 6, marginBottom: 8 },
  miniPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  miniPillText: { fontSize: 10, fontWeight: '700' },
  memberActions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  smallButton: { minHeight: 34, paddingVertical: 6, paddingHorizontal: 10 },
  activityRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8, marginTop: 8 },
  activityAction: { fontSize: 13, fontWeight: '600' },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
