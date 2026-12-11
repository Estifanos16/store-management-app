import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminTransaction } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

const STATUS_FILTERS = [
  { label: 'All', value: 'all' as const },
  { label: 'Completed', value: 'COMPLETED' as const },
  { label: 'Pending', value: 'PENDING' as const },
  { label: 'Failed', value: 'FAILED' as const },
];

const formatCurrency = (amount: number | string) => `ETB ${Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const statusColor = (status: string, colors: any) =>
  status === 'COMPLETED' ? colors.success : status === 'FAILED' ? colors.error : colors.warning;

export default function AdminTransactionsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [transactions, setTransactions] = useState<AdminTransaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState<'all' | 'COMPLETED' | 'PENDING' | 'FAILED'>('all');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (pageNum: number, append: boolean) => {
    try {
      setError(null);
      const data = await adminApi.getTransactions({
        page: pageNum,
        pageSize: 20,
        q: search.trim() || undefined,
        status,
      });
      setTransactions((prev) => (append ? [...prev, ...data.transactions] : data.transactions));
      setTotal(data.total);
      setPage(pageNum);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load transactions');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
      setIsLoadingMore(false);
    }
  }, [search, status]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLoading(true);
      load(1, false);
    }, search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [load, search]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await load(1, false);
  };

  const loadMore = () => {
    if (isLoadingMore || transactions.length >= total) return;
    setIsLoadingMore(true);
    load(page + 1, true);
  };

  const hasMore = transactions.length < total;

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
        <Text style={[styles.title, { color: colors.text }]}>Transactions</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Shop sales recorded on the platform
        </Text>
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search sale #, shop, seller..."
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />
        <View style={styles.filterRow}>
          {STATUS_FILTERS.map((f) => (
            <TouchableOpacity
              key={f.value}
              style={[
                styles.chip,
                {
                  borderColor: colors.border,
                  backgroundColor: status === f.value ? colors.primary : colors.card,
                },
              ]}
              onPress={() => setStatus(f.value)}
            >
              <Text style={{ color: status === f.value ? '#FFFFFF' : colors.text, fontSize: 12, fontWeight: '600' }}>
                {f.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={() => load(1, false)}>
            Tap to retry
          </Text>
        </View>
      ) : (
        <FlatList
          data={transactions}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'creditcard', android: 'credit_card', web: 'credit_card' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No transactions found</Text>
            </View>
          }
          ListFooterComponent={
            isLoadingMore ? (
              <ActivityIndicator size="small" color={colors.primary} style={styles.footer} />
            ) : undefined
          }
          renderItem={({ item }) => (
            <Card style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={styles.cardHeaderText}>
                  <Text style={[styles.saleNumber, { color: colors.text }]}>{item.saleNumber}</Text>
                  <Text style={[styles.meta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {item.shop.name} • {item.seller.name}
                  </Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: statusColor(item.status, colors) + '22' }]}>
                  <Text style={[styles.statusText, { color: statusColor(item.status, colors) }]}>
                    {item.status}
                  </Text>
                </View>
              </View>
              <View style={styles.cardBody}>
                <Text style={[styles.amount, { color: colors.text }]}>{formatCurrency(item.totalAmount)}</Text>
                <Text style={[styles.meta, { color: colors.textSecondary }]}>
                  {item.paymentMethod.replace('_', ' ')} • {formatDate(item.createdAt)}
                </Text>
              </View>
            </Card>
          )}
        />
      )}
      {!error && hasMore && transactions.length > 0 && (
        <Text style={[styles.count, { color: colors.textSecondary }]}>
          Showing {transactions.length} of {total}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 13, marginTop: 4, marginBottom: 12 },
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 10,
  },
  filterRow: { flexDirection: 'row', gap: 8, flexWrap: 'wrap' },
  chip: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  list: { padding: 20, paddingTop: 8 },
  card: { padding: 14, marginBottom: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start' },
  cardHeaderText: { flex: 1, marginRight: 8 },
  saleNumber: { fontSize: 15, fontWeight: '700' },
  meta: { fontSize: 12, marginTop: 3 },
  statusPill: { borderRadius: 10, paddingHorizontal: 8, paddingVertical: 3 },
  statusText: { fontSize: 11, fontWeight: '700' },
  cardBody: { marginTop: 10, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  amount: { fontSize: 16, fontWeight: '700' },
  count: { textAlign: 'center', fontSize: 12, paddingBottom: 12 },
  footer: { paddingVertical: 16 },
  stateContainer: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
