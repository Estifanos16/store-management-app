import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { adminApi, AdminStats } from '@/src/services/api/adminApi';
import { shopsApi, ShopSummary } from '@/src/services/api/shopsApi';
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

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    try {
      setError(null);
      const [data, shopList] = await Promise.all([
        adminApi.getStats(),
        shopsApi.getShops(),
      ]);
      setStats(data);
      setShops(shopList);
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
              <StatTile title="Total Shops" value={stats.shops} icon={{ ios: 'building.2', android: 'business', web: 'business' }} color="primary" />
              <StatTile title="Total Users" value={stats.users} icon={{ ios: 'person.2', android: 'group', web: 'group' }} color="primary" />
            </View>
            <View style={styles.cardsContainer}>
              <StatTile title="Active Shops" value={activeShops} icon={{ ios: 'checkmark.circle', android: 'check_circle', web: 'check_circle' }} color="success" />
              <StatTile title="Suspended Shops" value={suspendedShops} icon={{ ios: 'pause.circle', android: 'pause_circle', web: 'pause_circle' }} color={suspendedShops > 0 ? 'error' : 'primary'} />
            </View>
            <View style={styles.cardsContainer}>
              <StatTile title="Owner Memberships" value={stats.memberships?.OWNER ?? 0} icon={{ ios: 'person.badge.shield.checkmark', android: 'admin_panel_settings', web: 'admin_panel_settings' }} color="success" />
              <StatTile title="Seller Memberships" value={stats.memberships?.SELLER ?? 0} icon={{ ios: 'person', android: 'person', web: 'person' }} color="primary" />
            </View>

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Sales & Revenue (net of returns)</Text>
            <View style={styles.cardsContainer}>
              <StatTile title="Completed Sales" value={stats.completedSales} icon={{ ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' }} color="primary" />
              <StatTile title="Net Revenue" value={formatCurrency(stats.totalRevenue)} icon={{ ios: 'dollarsign.circle', android: 'attach_money', web: 'attach_money' }} color="success" />
            </View>
            <View style={styles.cardsContainer}>
              <StatTile title="Net Profit" value={formatCurrency(stats.totalProfit)} icon={{ ios: 'chart.line.uptrend.xyaxis', android: 'assessment', web: 'assessment' }} color="success" />
              <StatTile title="Total Expenses" value={formatCurrency(stats.totalExpenses)} icon={{ ios: 'banknote', android: 'payments', web: 'payments' }} color="warning" />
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
  card: { padding: 16, marginBottom: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 14 },
  rowValue: { fontSize: 14, fontWeight: '600' },
});
