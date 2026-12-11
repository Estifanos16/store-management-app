import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { adminApi, AdminStats, AdminAuditLog } from '@/src/services/api/adminApi';
import { shopsApi, ShopSummary } from '@/src/services/api/shopsApi';
import { useRouter } from 'expo-router';
import {
  describeAuditAction,
  describeAuditDetail,
  describeAuditResource,
  auditActionTone,
  formatAuditTimestampShort,
} from '@/src/utils/auditLog';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, StatTile } from '@/src/components/common';

const ITEM_STATUS_LABELS: Record<string, string> = {
  IN_STOCK: 'In Stock',
  SOLD: 'Sold',
  RETURNED: 'Returned',
  DAMAGED: 'Damaged',
  LOST: 'Lost',
};

export default function AdminOverviewScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const router = useRouter();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [activities, setActivities] = useState<AdminAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      setError(null);
      const [data, shopList, auditData] = await Promise.all([
        adminApi.getStats(),
        shopsApi.getShops(),
        adminApi.getAuditLogs({ page: 1, pageSize: 5 }),
      ]);
      setStats(data);
      setShops(shopList);
      setActivities(auditData.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load stats');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadStats, 0);
    return () => clearTimeout(timer);
  }, [loadStats]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadStats();
  };

  const formatCurrency = (amount: number | string) => `ETB ${Number(amount).toFixed(2)}`;

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  const activeShops = shops.filter((s) => s.status !== 'SUSPENDED').length;
  const suspendedShops = shops.filter((s) => s.status === 'SUSPENDED').length;
  const itemEntries = stats ? Object.entries(stats.items ?? {}) : [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
      >
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>Platform Overview</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            All shops and users across the platform
          </Text>
        </View>

        {error && (
          <Card style={styles.errorCard}>
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
            <Text style={[styles.retryText, { color: colors.primary }]} onPress={loadStats}>
              Tap to retry
            </Text>
          </Card>
        )}

        {stats && (
          <>
            {stats.unmatchedReturns > 0 && (
              <Card style={[styles.warningCard, { backgroundColor: colors.warningBg }]}>
                <Text style={[styles.warningTitle, { color: colors.warningText }]}>
                  {stats.unmatchedReturns} unmatched return{stats.unmatchedReturns === 1 ? '' : 's'}
                </Text>
                <Text style={[styles.warningBody, { color: colors.warningText }]}>
                  Legacy returns without a sale link are excluded from net revenue/profit figures.
                </Text>
              </Card>
            )}

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Shops & Users</Text>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Total Shops" value={stats.shops} icon={{ ios: 'building.2', android: 'business', web: 'business' }} color="primary" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Total Users" value={stats.users} icon={{ ios: 'person.2', android: 'group', web: 'group' }} color="primary" />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Active Shops" value={activeShops} icon={{ ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' }} color="success" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Suspended Shops" value={suspendedShops} icon={{ ios: 'pause.circle', android: 'pause_circle', web: 'pause_circle' }} color={suspendedShops > 0 ? 'error' : 'primary'} />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Owner Memberships" value={stats.memberships?.OWNER ?? 0} icon={{ ios: 'person.badge.shield.checkmark', android: 'admin_panel_settings', web: 'admin_panel_settings' }} color="success" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Seller Memberships" value={stats.memberships?.SELLER ?? 0} icon={{ ios: 'person', android: 'person', web: 'person' }} color="primary" />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="New Shops (30d)" value={stats.newShops30d ?? 0} icon={{ ios: 'building.2.crop.circle', android: 'storefront', web: 'storefront' }} color="primary" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="New Users (30d)" value={stats.newUsers30d ?? 0} icon={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }} color="primary" />
              </View>
            </View>
            {stats.usersByStatus && (
              <Card style={styles.card}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>User Account Status</Text>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Active</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{stats.usersByStatus.active}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Suspended</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{stats.usersByStatus.suspended}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Archived</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{stats.usersByStatus.archived}</Text>
                </View>
              </Card>
            )}

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Sales & Revenue (net of returns)</Text>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Completed Sales" value={stats.completedSales} icon={{ ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' }} color="primary" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Net Revenue" value={formatCurrency(stats.totalRevenue)} icon={{ ios: 'dollarsign.circle', android: 'attach_money', web: 'attach_money' }} color="success" />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Net Profit" value={formatCurrency(stats.totalProfit)} icon={{ ios: 'chart.line.uptrend.xyaxis', android: 'assessment', web: 'assessment' }} color="success" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Total Expenses" value={formatCurrency(stats.totalExpenses)} icon={{ ios: 'banknote', android: 'payments', web: 'payments' }} color="warning" />
              </View>
            </View>

            {stats.returnedCount > 0 && (
              <Card style={styles.card}>
                <Text style={[styles.cardTitle, { color: colors.text }]}>Returns</Text>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Returned items</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{stats.returnedCount}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Returned revenue</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{formatCurrency(stats.returnedRevenue)}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Returned profit</Text>
                  <Text style={[styles.rowValue, { color: colors.text }]}>{formatCurrency(stats.returnedProfit)}</Text>
                </View>
                <View style={styles.row}>
                  <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Gross revenue (before returns)</Text>
                  <Text style={[styles.rowValue, { color: colors.textSecondary }]}>{formatCurrency(stats.grossRevenue)}</Text>
                </View>
              </Card>
            )}

            {itemEntries.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Inventory by Status</Text>
                <Card style={styles.card}>
                  {itemEntries.map(([status, count]) => (
                    <View key={status} style={styles.row}>
                      <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>
                        {ITEM_STATUS_LABELS[status] ?? status}
                      </Text>
                      <Text style={[styles.rowValue, { color: colors.text }]}>{count}</Text>
                    </View>
                  ))}
                </Card>
              </>
            )}

            <View style={styles.activityHeader}>
              <Text style={[styles.sectionTitle, { color: colors.text, marginBottom: 0 }]}>Recent Activities</Text>
              <Text style={[styles.viewAllText, { color: colors.primary }]} onPress={() => router.push('/admin/audit')}>
                View all
              </Text>
            </View>
            {activities.length === 0 ? (
              <Card style={styles.card}>
                <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>No recent activity</Text>
              </Card>
            ) : (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.activityScroll}
                style={styles.activityScrollView}>
                {activities.map((log) => {
                  const tone = auditActionTone(log);
                  const toneColors = {
                    success: { bg: colors.successBg, fg: colors.successText },
                    warning: { bg: colors.warningBg, fg: colors.warningText },
                    error: { bg: colors.errorBg, fg: colors.errorText },
                    primary: { bg: colors.primary + '20', fg: colors.primary },
                  }[tone];
                  const detail = describeAuditDetail(log);
                  const resource = describeAuditResource(log.resource);
                  return (
                    <Card key={log.id} style={styles.activityCard}>
                      <View style={[styles.activityChip, { backgroundColor: toneColors.bg }]}>
                        <Text style={[styles.activityChipText, { color: toneColors.fg }]} numberOfLines={2}>
                          {describeAuditAction(log)}
                        </Text>
                      </View>
                      <Text style={[styles.activityMeta, { color: colors.textSecondary }]} numberOfLines={2}>
                        {log.actorEmail ?? 'system'}
                        {resource ? `  •  ${resource}` : ''}
                        {detail ? `\n${detail}` : ''}
                      </Text>
                      <Text style={[styles.activityTime, { color: colors.textSecondary }]}>
                        {formatAuditTimestampShort(log.createdAt)}
                      </Text>
                    </Card>
                  );
                })}
              </ScrollView>
            )}
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  scrollView: { flex: 1 },
  scrollContent: { padding: 20 },
  header: { marginBottom: 20 },
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 15, marginTop: 4 },
  errorCard: { padding: 16, marginBottom: 16 },
  errorText: { fontSize: 14 },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  warningCard: { padding: 16, marginBottom: 16, borderRadius: 12 },
  warningTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  warningBody: { fontSize: 13 },
  sectionTitle: { fontSize: 18, fontWeight: '700', marginBottom: 12, marginTop: 8, letterSpacing: -0.3 },
  cardsContainer: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  tileWrapper: { flex: 1 },
  card: { padding: 16, marginBottom: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 14 },
  rowValue: { fontSize: 14, fontWeight: '600' },
  activityHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
    marginTop: 8,
  },
  viewAllText: { fontSize: 14, fontWeight: '600' },
  activityScrollView: { marginHorizontal: -20 },
  activityScroll: { paddingHorizontal: 20, gap: 10 },
  activityCard: { width: 260, padding: 14, marginBottom: 0 },
  activityChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start', marginBottom: 10 },
  activityChipText: { fontSize: 13, fontWeight: '700' },
  activityMeta: { fontSize: 12, marginBottom: 8 },
  activityTime: { fontSize: 11 },
});
