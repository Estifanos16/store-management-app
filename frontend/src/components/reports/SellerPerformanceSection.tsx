import React, { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import { useAuth } from '@/src/contexts/AuthContext';
import { reportsApi, SellerOverviewRow } from '@/src/services/api/reportsApi';
import { Card } from '@/src/components/common';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { ReportPeriod, ReportRange, describeRange, rangeForPeriod } from '@/src/utils/reportDates';
import { PeriodFilter } from './PeriodFilter';

const formatMoney = (n: number) => `ETB ${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

const sellerStatus = (
  s: SellerOverviewRow,
  colors: (typeof Colors)[keyof typeof Colors],
): { label: string; color: string; bg: string } | null => {
  if (s.membershipActive === false) return { label: 'Inactive', color: colors.warningText, bg: colors.warningBg };
  if (s.userActive === false) return { label: 'Suspended', color: colors.errorText, bg: colors.errorBg };
  return null;
};

export function SellerPerformanceSection() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop } = useAuth();

  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [sellers, setSellers] = useState<SellerOverviewRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const range = useMemo<ReportRange>(
    () => rangeForPeriod(period, customFrom, customTo),
    [period, customFrom, customTo],
  );

  const load = useCallback(async () => {
    if (!currentShop) return;
    try {
      const data = await reportsApi.getSellerOverview(currentShop.id, range);
      setError(null);
      setSellers(data.sellers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load seller performance');
    }
  }, [currentShop, range]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const isLoading = !!currentShop && sellers === null && !error;

  const openSeller = (sellerId: string) => {
    const params: Record<string, string> = {};
    if (range.from) params.from = range.from;
    if (range.to) params.to = range.to;
    router.push({ pathname: '/reports/seller/[sellerId]', params: { sellerId, ...params } });
  };

  return (
    <View>
      <Text style={[styles.sectionTitle, { color: colors.text }]}>Seller Performance</Text>
      <Text style={[styles.sectionSub, { color: colors.textSecondary }]}>
        Compare sellers · {describeRange(range)}
      </Text>

      <PeriodFilter
        period={period}
        onPeriodChange={setPeriod}
        customFrom={customFrom}
        customTo={customTo}
        onCustomFromChange={setCustomFrom}
        onCustomToChange={setCustomTo}
      />

      {error && (
        <Card style={styles.messageCard}>
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
        </Card>
      )}

      {!currentShop ? (
        <Card style={styles.messageCard}>
          <Text style={[styles.emptySub, { color: colors.textSecondary }]}>Select a shop to view seller performance.</Text>
        </Card>
      ) : isLoading ? (
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      ) : !error && (!sellers || sellers.length === 0) ? (
        <Card style={styles.messageCard}>
          <SymbolView name={{ ios: 'person.2', android: 'group', web: 'group' }} tintColor={colors.textSecondary} size={40} />
          <Text style={[styles.emptyText, { color: colors.text }]}>No sellers yet</Text>
          <Text style={[styles.emptySub, { color: colors.textSecondary }]}>
            Sellers you add to this shop will appear here with their sales performance.
          </Text>
        </Card>
      ) : (
        (sellers ?? []).map((s) => {
          const status = sellerStatus(s, colors);
          return (
            <TouchableOpacity key={s.sellerId} onPress={() => openSeller(s.sellerId)} activeOpacity={0.7}>
              <Card style={styles.sellerCard}>
                <View style={styles.sellerHeader}>
                  <View style={styles.sellerNameWrap}>
                    <Text style={[styles.sellerName, { color: colors.text }]} numberOfLines={1}>
                      {s.name}
                    </Text>
                    <Text style={[styles.sellerMeta, { color: colors.textSecondary }]}>
                      {s.salesCount} sale{s.salesCount === 1 ? '' : 's'} · {s.itemsSold} item{s.itemsSold === 1 ? '' : 's'}
                      {s.returnedItems > 0 ? ` · ${s.returnedItems} returned` : ''}
                    </Text>
                  </View>
                  {status && (
                    <View style={[styles.statusBadge, { backgroundColor: status.bg }]}>
                      <Text style={[styles.statusBadgeText, { color: status.color }]}>{status.label}</Text>
                    </View>
                  )}
                  <SymbolView
                    name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                    tintColor={colors.textSecondary}
                    size={18}
                  />
                </View>
                <View style={styles.metricRow}>
                  <View style={styles.metric}>
                    <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Revenue</Text>
                    <Text style={[styles.metricValue, { color: colors.text }]} numberOfLines={1}>{formatMoney(s.revenue)}</Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Profit</Text>
                    <Text style={[styles.metricValue, { color: s.profit >= 0 ? colors.success : colors.error }]} numberOfLines={1}>
                      {formatMoney(s.profit)}
                    </Text>
                  </View>
                  <View style={styles.metric}>
                    <Text style={[styles.metricLabel, { color: colors.textSecondary }]}>Margin</Text>
                    <Text style={[styles.metricValue, { color: colors.text }]}>{s.margin.toFixed(1)}%</Text>
                  </View>
                </View>
              </Card>
            </TouchableOpacity>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
    marginTop: 8,
  },
  sectionSub: {
    fontSize: 13,
    marginBottom: 12,
  },
  loading: {
    marginVertical: 24,
  },
  messageCard: {
    padding: 24,
    alignItems: 'center',
    marginBottom: 12,
  },
  errorText: {
    fontSize: 13,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '700',
    marginTop: 12,
    marginBottom: 4,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
  },
  sellerCard: {
    padding: 16,
    marginBottom: 10,
  },
  sellerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  sellerNameWrap: {
    flex: 1,
    marginRight: 8,
  },
  sellerName: {
    fontSize: 16,
    fontWeight: '700',
  },
  sellerMeta: {
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
    marginRight: 8,
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  metricRow: {
    flexDirection: 'row',
    marginTop: 12,
    gap: 16,
  },
  metric: {
    flex: 1,
  },
  metricLabel: {
    fontSize: 11,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: 2,
  },
  metricValue: {
    fontSize: 14,
    fontWeight: '700',
  },
});
