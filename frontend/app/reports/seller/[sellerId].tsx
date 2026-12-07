import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { VictoryBar, VictoryChart } from 'victory-native';

import { useAuth } from '@/src/contexts/AuthContext';
import { reportsApi, SellerDetailResponse } from '@/src/services/api/reportsApi';
import { Card } from '@/src/components/common';
import { PeriodFilter } from '@/src/components/reports/PeriodFilter';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { ReportPeriod, describeRange, rangeForPeriod } from '@/src/utils/reportDates';

const formatMoney = (n: number) => `ETB ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const PAYMENT_LABELS: Record<string, string> = {
  CASH: 'Cash',
  MOBILE_MONEY: 'Mobile Money',
  CARD: 'Card',
  BANK_TRANSFER: 'Bank Transfer',
};

const GRANULARITIES = ['day', 'week', 'month'] as const;

const bucketLabel = (key: string, granularity: string) => {
  const d = new Date(`${key}T00:00:00`);
  if (granularity === 'month') return d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

export default function SellerReportScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop, isOwner } = useAuth();
  const { sellerId, from, to } = useLocalSearchParams<{ sellerId: string; from?: string; to?: string }>();

  // Seed the filter from the overview's range so both screens agree.
  const initial = useMemo(() => {
    const hasRange = !!from || !!to;
    return {
      period: (hasRange ? 'custom' : 'month') as ReportPeriod,
      customFrom: from ? String(from).slice(0, 10) : '',
      customTo: to ? String(to).slice(0, 10) : '',
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [period, setPeriod] = useState<ReportPeriod>(initial.period);
  const [customFrom, setCustomFrom] = useState(initial.customFrom);
  const [customTo, setCustomTo] = useState(initial.customTo);
  const [granularity, setGranularity] = useState<'day' | 'week' | 'month'>('day');
  const [data, setData] = useState<SellerDetailResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo(() => rangeForPeriod(period, customFrom, customTo), [period, customFrom, customTo]);

  const load = useCallback(async () => {
    if (!currentShop || !sellerId) return;
    try {
      const result = await reportsApi.getSellerDetail(currentShop.id, sellerId, { ...range, granularity });
      setError(null);
      setData(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load seller report');
    }
  }, [currentShop, sellerId, range, granularity]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const isLoading = !!currentShop && !!sellerId && data === null && !error;

  if (!isOwner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Card style={styles.messageCard}>
          <SymbolView name={{ ios: 'lock', android: 'lock', web: 'lock' }} tintColor={colors.warning} size={32} />
          <Text style={[styles.messageTitle, { color: colors.text }]}>Owner Access Required</Text>
          <Text style={[styles.messageSub, { color: colors.textSecondary }]}>
            Seller performance reports are only available to shop owners.
          </Text>
        </Card>
      </View>
    );
  }

  const s = data?.summary;
  const chartData = (data?.activity.buckets ?? []).map((b) => ({
    x: bucketLabel(b.key, data?.activity.granularity ?? 'day'),
    y: b.revenue,
  }));

  const stat = (label: string, value: string, color?: string) => (
    <View style={styles.statCell} key={label}>
      <Text style={[styles.statLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.statValue, { color: color ?? colors.text }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
        {value}
      </Text>
    </View>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backRow}>
          <SymbolView
            name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
            tintColor={colors.primary}
            size={22}
          />
          <Text style={[styles.backText, { color: colors.primary }]}>Seller Performance</Text>
        </TouchableOpacity>

        <Text style={[styles.title, { color: colors.text }]} numberOfLines={1}>
          {data?.seller.name ?? 'Seller Report'}
        </Text>
        {data?.seller.membershipActive === false && (
          <Text style={[styles.sellerNote, { color: colors.warning }]}>Inactive membership — historical data shown.</Text>
        )}

        <PeriodFilter
          period={period}
          onPeriodChange={setPeriod}
          customFrom={customFrom}
          customTo={customTo}
          onCustomFromChange={setCustomFrom}
          onCustomToChange={setCustomTo}
        />
        <Text style={[styles.rangeLabel, { color: colors.textSecondary }]}>{describeRange(range)}</Text>

        {error && (
          <Card style={styles.messageCard}>
            <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          </Card>
        )}

        {isLoading ? (
          <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
        ) : data && s ? (
          <>
            {/* Summary */}
            <Card style={styles.card}>
              <View style={styles.statGrid}>
                {stat('Items Sold', String(s.itemsSold))}
                {stat('Sales', String(s.salesCount))}
                {stat('Revenue', formatMoney(s.revenue))}
                {stat('Profit', formatMoney(s.profit), s.profit >= 0 ? colors.success : colors.error)}
                {stat('Margin', `${s.margin.toFixed(1)}%`)}
                {stat('Avg Sale', formatMoney(s.avgTransactionValue))}
                {stat('Returned', `${s.returnedItems} (${s.returnRate.toFixed(1)}%)`)}
                {stat('Discounts', formatMoney(s.discounts))}
              </View>
              {s.unmatchedReturns > 0 && (
                <Text style={[styles.note, { color: colors.warning }]}>
                  {s.unmatchedReturns} return{s.unmatchedReturns === 1 ? '' : 's'} could not be matched to a sale line.
                </Text>
              )}
            </Card>

            {/* Products */}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Products Sold</Text>
            {data.products.length === 0 ? (
              <Card style={styles.messageCard}>
                <Text style={[styles.messageSub, { color: colors.textSecondary }]}>No products sold in this period.</Text>
              </Card>
            ) : (
              <Card style={styles.card}>
                {data.products.map((p, i) => (
                  <View key={p.productId} style={[styles.row, i < data.products.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
                    <View style={styles.rowMain}>
                      <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{p.name}</Text>
                      <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                        {p.unitsSold} sold · {p.margin.toFixed(1)}% margin
                      </Text>
                    </View>
                    <View style={styles.rowRight}>
                      <Text style={[styles.rowValue, { color: colors.text }]}>{formatMoney(p.revenue)}</Text>
                      <Text style={[styles.rowSub, { color: p.profit >= 0 ? colors.success : colors.error }]}>
                        {formatMoney(p.profit)}
                      </Text>
                    </View>
                  </View>
                ))}
              </Card>
            )}

            {/* Activity chart */}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Sales Activity</Text>
            <Card style={styles.card}>
              <View style={styles.chipRow}>
                {GRANULARITIES.map((g) => {
                  const active = granularity === g;
                  return (
                    <TouchableOpacity
                      key={g}
                      onPress={() => setGranularity(g)}
                      style={[
                        styles.chip,
                        { borderColor: active ? colors.primary : colors.border, backgroundColor: active ? colors.primary + '14' : colors.card },
                      ]}>
                      <Text style={[styles.chipText, { color: active ? colors.primary : colors.textSecondary }]}>
                        {g[0].toUpperCase() + g.slice(1)}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              {chartData.length === 0 ? (
                <Text style={[styles.emptyChart, { color: colors.textSecondary }]}>No sales in this period.</Text>
              ) : (
                <VictoryChart height={220} width={340} domainPadding={{ x: 24, y: 12 }} padding={{ top: 8, bottom: 40, left: 48, right: 12 }}>
                  <VictoryBar
                    data={chartData}
                    barWidth={14}
                    cornerRadius={3}
                    labels={({ datum }) => (datum.y > 0 ? formatMoney(datum.y) : '')}
                    style={{
                      data: { fill: colors.primary },
                      labels: { fontSize: 9, fill: colors.textSecondary },
                    }}
                  />
                </VictoryChart>
              )}
            </Card>

            {/* Returns & discounts */}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Returns & Discounts</Text>
            <Card style={styles.card}>
              <View style={styles.row}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Returned items</Text>
                <Text style={[styles.rowValue, { color: colors.text }]}>
                  {s.returnedItems} · {s.returnRate.toFixed(1)}% of items sold
                </Text>
              </View>
              <View style={[styles.row, { borderTopWidth: 1, borderTopColor: colors.border, marginTop: 10, paddingTop: 10 }]}>
                <Text style={[styles.rowTitle, { color: colors.text }]}>Total discounts given</Text>
                <Text style={[styles.rowValue, { color: colors.text }]}>{formatMoney(s.discounts)}</Text>
              </View>
              {data.returns.topReturnedProducts.length > 0 && (
                <View style={{ marginTop: 10 }}>
                  <Text style={[styles.subLabel, { color: colors.textSecondary }]}>Most returned products</Text>
                  {data.returns.topReturnedProducts.map((p, i) => (
                    <View key={p.productId} style={styles.row}>
                      <Text style={[styles.rowSub, { color: colors.text, flex: 1 }]} numberOfLines={1}>{p.name}</Text>
                      <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                        {p.units} × {formatMoney(p.refundRevenue)}
                      </Text>
                    </View>
                  ))}
                </View>
              )}
            </Card>

            {/* Payment methods */}
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Payment Methods</Text>
            <Card style={styles.card}>
              {data.payments.length === 0 ? (
                <Text style={[styles.rowSub, { color: colors.textSecondary }]}>No payments in this period.</Text>
              ) : (
                data.payments.map((p, i) => (
                  <View key={p.method} style={[styles.row, i < data.payments.length - 1 && { borderBottomWidth: 1, borderBottomColor: colors.border }]}>
                    <Text style={[styles.rowTitle, { color: colors.text }]}>{PAYMENT_LABELS[p.method] ?? p.method}</Text>
                    <Text style={[styles.rowSub, { color: colors.textSecondary }]}>
                      {p.salesCount} sale{p.salesCount === 1 ? '' : 's'} · {formatMoney(p.revenue)}
                    </Text>
                  </View>
                ))
              )}
            </Card>
          </>
        ) : null}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 48 },
  backRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  backText: { fontSize: 15, fontWeight: '600', marginLeft: 2 },
  title: { fontSize: 24, fontWeight: '700', marginBottom: 4 },
  sellerNote: { fontSize: 13, marginBottom: 8 },
  rangeLabel: { fontSize: 13, marginTop: 4, marginBottom: 16 },
  loading: { marginVertical: 32 },
  card: { padding: 16, marginBottom: 20 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  statCell: { width: '50%', paddingVertical: 8, paddingRight: 8 },
  statLabel: { fontSize: 11, textTransform: 'uppercase', letterSpacing: 0.4, marginBottom: 2 },
  statValue: { fontSize: 15, fontWeight: '700' },
  note: { fontSize: 12, marginTop: 8 },
  sectionTitle: { fontSize: 17, fontWeight: '700', marginBottom: 10, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 },
  rowMain: { flex: 1, marginRight: 8 },
  rowRight: { alignItems: 'flex-end' },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowValue: { fontSize: 14, fontWeight: '700' },
  rowSub: { fontSize: 12, marginTop: 1 },
  subLabel: { fontSize: 12, fontWeight: '600', marginBottom: 4, textTransform: 'uppercase', letterSpacing: 0.4 },
  chipRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
  chip: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: 14, borderWidth: 1 },
  chipText: { fontSize: 13, fontWeight: '600' },
  emptyChart: { textAlign: 'center', paddingVertical: 40, fontSize: 14 },
  messageCard: { padding: 24, alignItems: 'center', marginBottom: 16 },
  messageTitle: { fontSize: 17, fontWeight: '700', marginTop: 12, marginBottom: 6 },
  messageSub: { fontSize: 13, textAlign: 'center' },
  errorText: { fontSize: 13 },
});
