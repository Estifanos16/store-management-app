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

function DetailRow({
  label,
  value,
  colors,
  valueColor,
}: {
  label: string;
  value: string;
  colors: (typeof Colors)[keyof typeof Colors];
  valueColor?: string;
}) {
  return (
    <View style={detailStyles.row}>
      <Text style={[detailStyles.label, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[detailStyles.value, { color: valueColor ?? colors.text }]}>{value}</Text>
    </View>
  );
}

const detailStyles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 4,
  },
  label: { fontSize: 13 },
  value: { fontSize: 13, fontWeight: '600', flexShrink: 1, textAlign: 'right', marginLeft: 12 },
});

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
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadTeam = useCallback(async () => {
    if (!currentShop) {
      setMembers([]);
      setIsLoading(false);
      setIsRefreshing(false);
      return;
    }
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
      `${next ? 'Activate' : 'Deactivate'} ${member.name}? ${next ? '' : 'They will lose access to this shop only — their account and other shops are unaffected.'}`,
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

  if (!currentShop) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Text style={[styles.title, { color: colors.text }]}>Team</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Select a shop to manage its members.
        </Text>
      </View>
    );
  }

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
              title="Add Member"
              onPress={() => router.push('/team/add')}
              icon={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }}
              style={styles.addButton}
            />
          </View>
        }
        renderItem={({ item }) => (
          <Card style={styles.memberCard}>
            <TouchableOpacity
              style={styles.memberHeader}
              onPress={() => setExpandedId(expandedId === item.userId ? null : item.userId)}
              activeOpacity={0.7}
            >
              <View style={[styles.avatar, { backgroundColor: colors.primary }]}>
                <Text style={styles.avatarText}>{item.name.charAt(0).toUpperCase()}</Text>
              </View>
              <View style={styles.memberInfo}>
                <Text style={[styles.memberName, { color: colors.text }]}>{item.name}</Text>
                <Text style={[styles.memberEmail, { color: colors.textSecondary }]}>{item.email}</Text>
                <Text style={[styles.memberMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.phone ? `${item.phone} • ` : ''}{item.role} • Added {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'} • by {addedByLabel(item)}
                </Text>
              </View>
              <View style={styles.badges}>
                <View style={[styles.roleBadge, { backgroundColor: item.role === 'OWNER' ? colors.primary : colors.warning }]}>
                  <Text style={styles.roleBadgeText}>{item.role}</Text>
                </View>
                {!item.membershipActive ? (
                  <View style={[styles.roleBadge, { backgroundColor: colors.neutralBg ?? colors.border }]}>
                    <Text style={[styles.roleBadgeText, { color: colors.neutralText ?? colors.textSecondary }]}>MEMBERSHIP OFF</Text>
                  </View>
                ) : !item.userActive ? (
                  <View style={[styles.roleBadge, { backgroundColor: colors.error }]}>
                    <Text style={styles.roleBadgeText}>ACCOUNT OFF</Text>
                  </View>
                ) : null}
                {item.mustChangePassword && isActive(item) && (
                  <View style={[styles.roleBadge, { backgroundColor: colors.warning }]}>
                    <Text style={styles.roleBadgeText}>PWD PENDING</Text>
                  </View>
                )}
              </View>
            </TouchableOpacity>
            {expandedId === item.userId && (
              <View style={[styles.detailBox, { borderTopColor: colors.border }]}>
                <DetailRow label="Phone" value={item.phone || '—'} colors={colors} />
                <DetailRow label="Role" value={item.role} colors={colors} />
                <DetailRow
                  label="Account"
                  value={item.userActive ? 'Active' : 'Deactivated'}
                  valueColor={item.userActive ? colors.successText : colors.error}
                  colors={colors}
                />
                <DetailRow
                  label="Membership"
                  value={item.membershipActive ? 'Active' : 'Deactivated'}
                  valueColor={item.membershipActive ? colors.successText : colors.error}
                  colors={colors}
                />
                <DetailRow
                  label="Added"
                  value={item.createdAt ? new Date(item.createdAt).toLocaleString() : '—'}
                  colors={colors}
                />
                <DetailRow label="Added by" value={addedByLabel(item)} colors={colors} />
              </View>
            )}
            {item.role === 'SELLER' && (
              <View style={styles.actionsRow}>
                {item.userId !== user?.id && (
                  <TouchableOpacity
                    style={[
                      styles.actionButton,
                      { borderColor: isActive(item) ? colors.error : colors.primary },
                    ]}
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
                          size={16}
                        />
                        <Text
                          style={[
                            styles.actionButtonText,
                            { color: isActive(item) ? colors.error : colors.primary },
                          ]}
                          numberOfLines={1}
                        >
                          {isActive(item) ? 'Deactivate' : 'Activate'}
                        </Text>
                      </>
                    )}
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.actionButton, styles.removeActionButton, { borderColor: colors.error }]}
                  onPress={() => removeMember(item)}
                  disabled={updatingId === item.userId}
                >
                  <Text style={[styles.actionButtonText, { color: colors.error }]} numberOfLines={1}>
                    Remove
                  </Text>
                </TouchableOpacity>
              </View>
            )}
            {expandedId === item.userId && item.role === 'SELLER' && (
              <Button
                title="See Performance Report"
                variant="outline"
                onPress={() =>
                  router.push({ pathname: '/reports/seller/[sellerId]', params: { sellerId: item.userId } })
                }
                icon={{ ios: 'chart.bar', android: 'bar_chart', web: 'bar_chart' }}
                style={styles.performanceButton}
              />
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
  memberCard: { padding: 10, marginBottom: 6 },
  detailBox: {
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 8,
    paddingTop: 4,
  },
  memberHeader: { flexDirection: 'row', alignItems: 'center' },
  avatar: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  memberInfo: { flex: 1, marginLeft: 10 },
  memberName: { fontSize: 15, fontWeight: '600' },
  memberEmail: { fontSize: 12, marginTop: 1 },
  memberMeta: { fontSize: 11, marginTop: 2 },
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
  actionsRow: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  actionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 7,
    gap: 5,
  },
  removeActionButton: {
    marginTop: 0,
  },
  performanceButton: {
    marginTop: 8,
  },
  actionButtonText: { fontSize: 12, fontWeight: '600' },
  emptyCard: { padding: 32, alignItems: 'center' },
  emptyText: { fontSize: 16, fontWeight: '600', marginTop: 12 },
});
