import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  TouchableOpacity,
} from 'react-native';
import { useRouter } from 'expo-router';
import { adminApi, AdminReport } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, StatTile } from '@/src/components/common';

const RANGES = [
  { label: '7 days', days: 7 },
  { label: '30 days', days: 30 },
  { label: '90 days', days: 90 },
];

const formatCurrency = (amount: number) => `ETB ${amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

export default function AdminReportsScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [days, setDays] = useState(30);
  const [report, setReport] = useState<AdminReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (rangeDays: number) => {
    try {
      setError(null);
      const to = new Date();
      const from = new Date(to.getTime() - rangeDays * 24 * 60 * 60 * 1000);
      const data = await adminApi.getReport({ from: from.toISOString(), to: to.toISOString() });
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load report');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => load(days), 0);
    return () => clearTimeout(timer);
  }, [days, load]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await load(days);
  };

  const selectRange = (rangeDays: number) => {
    setIsLoading(true);
    setDays(rangeDays);
  };

  if (isLoading && !report) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  const daily = [...(report?.daily ?? [])].reverse();

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
      >
        <Text style={[styles.title, { color: colors.text }]}>Platform Reports</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Shop growth, user growth and sales revenue
        </Text>

        <View style={styles.rangeRow}>
          {RANGES.map((r) => (
            <TouchableOpacity
              key={r.days}
              style={[
                styles.rangeChip,
                { borderColor: colors.border, backgroundColor: days === r.days ? colors.primary : colors.card },
              ]}
              onPress={() => selectRange(r.days)}
            >
              <Text style={{ color: days === r.days ? '#FFFFFF' : colors.text, fontWeight: '600', fontSize: 13 }}>
                {r.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {error && (
          <Card style={styles.errorCard}>
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
            <Text style={[styles.retryText, { color: colors.primary }]} onPress={() => load(days)}>
              Tap to retry
            </Text>
          </Card>
        )}

        {report && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Totals</Text>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="New Shops" value={report.totals.newShops} icon={{ ios: 'building.2', android: 'business', web: 'business' }} color="primary" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="New Users" value={report.totals.newUsers} icon={{ ios: 'person.badge.plus', android: 'person_add', web: 'person_add' }} color="primary" />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Sales" value={report.totals.sales} icon={{ ios: 'cart', android: 'shopping_cart', web: 'shopping_cart' }} color="success" />
              </View>
              <View style={styles.tileWrapper}>
                <StatTile title="Revenue" value={formatCurrency(report.totals.revenue)} icon={{ ios: 'dollarsign.circle', android: 'attach_money', web: 'attach_money' }} color="success" />
              </View>
            </View>
            <View style={styles.cardsContainer}>
              <View style={styles.tileWrapper}>
                <StatTile title="Profit" value={formatCurrency(report.totals.profit)} icon={{ ios: 'chart.line.uptrend.xyaxis', android: 'assessment', web: 'assessment' }} color="warning" />
              </View>
            </View>

            {report.topShops.length > 0 && (
              <>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Top Shops by Revenue</Text>
                <Card style={styles.card}>
                  {report.topShops.map((shop, i) => (
                    <TouchableOpacity
                      key={shop.shopId}
                      style={styles.topShopRow}
                      onPress={() => router.push({ pathname: '/admin/shops/[id]', params: { id: shop.shopId } })}
                    >
                      <Text style={[styles.topShopRank, { color: colors.textSecondary }]}>{i + 1}</Text>
                      <View style={styles.topShopText}>
                        <Text style={[styles.topShopName, { color: colors.text }]}>{shop.name}</Text>
                        <Text style={[styles.topShopMeta, { color: colors.textSecondary }]}>{shop.sales} sales</Text>
                      </View>
                      <Text style={[styles.topShopRevenue, { color: colors.text }]}>{formatCurrency(shop.revenue)}</Text>
                    </TouchableOpacity>
                  ))}
                </Card>
              </>
            )}

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Daily Activity</Text>
            <Card style={styles.card}>
              {daily.map((d) => (
                <View key={d.date} style={styles.dayRow}>
                  <Text style={[styles.dayDate, { color: colors.text }]}>{formatDate(d.date)}</Text>
                  <View style={styles.dayStats}>
                    <Text style={[styles.dayStat, { color: colors.textSecondary }]}>
                      {d.newShops} shop{d.newShops === 1 ? '' : 's'} · {d.newUsers} user{d.newUsers === 1 ? '' : 's'}
                    </Text>
                    <Text style={[styles.dayStat, { color: colors.textSecondary }]}>
                      {d.sales} sale{d.sales === 1 ? '' : 's'} · {formatCurrency(d.revenue)}
                    </Text>
                  </View>
                </View>
              ))}
            </Card>
          </>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  scroll: { padding: 20 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 14, marginTop: 4, marginBottom: 16 },
  rangeRow: { flexDirection: 'row', gap: 8, marginBottom: 20 },
  rangeChip: {
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  errorCard: { padding: 16, marginBottom: 16 },
  errorText: { fontSize: 14 },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 10, marginTop: 8 },
  cardsContainer: { flexDirection: 'row', gap: 12, marginBottom: 12 },
  tileWrapper: { flex: 1 },
  card: { padding: 14, marginBottom: 16 },
  topShopRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 10 },
  topShopRank: { width: 24, fontSize: 15, fontWeight: '700' },
  topShopText: { flex: 1 },
  topShopName: { fontSize: 15, fontWeight: '600' },
  topShopMeta: { fontSize: 12, marginTop: 2 },
  topShopRevenue: { fontSize: 14, fontWeight: '700' },
  dayRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: 'rgba(128,128,128,0.15)',
  },
  dayDate: { fontSize: 14, fontWeight: '600', width: 90 },
  dayStats: { flex: 1, alignItems: 'flex-end' },
  dayStat: { fontSize: 12 },
});
