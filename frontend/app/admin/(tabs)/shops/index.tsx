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
} from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminShopListItem } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

const STATUS_FILTERS = [
  { label: 'All', value: 'all' as const },
  { label: 'Active', value: 'ACTIVE' as const },
  { label: 'Suspended', value: 'SUSPENDED' as const },
];

export default function AdminShopsScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [shops, setShops] = useState<AdminShopListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [status, setStatus] = useState<'all' | 'ACTIVE' | 'SUSPENDED'>('all');
  const [search, setSearch] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadShops = useCallback(async () => {
    try {
      setError(null);
      const data = await adminApi.getShops({
        page: 1,
        pageSize: 100,
        q: search.trim() || undefined,
        status,
      });
      setShops(data.shops);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shops');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [search, status]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setIsLoading(true);
      loadShops();
    }, search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [loadShops, search]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadShops();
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
        <Text style={[styles.title, { color: colors.text }]}>All Shops</Text>
        <Text style={[styles.count, { color: colors.textSecondary }]}>{total} shop{total === 1 ? '' : 's'}</Text>
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search name, address, phone..."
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
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={loadShops}>
            Tap to retry
          </Text>
        </View>
      ) : shops.length === 0 ? (
        <View style={styles.stateContainer}>
          <SymbolView
            name={{ ios: 'building.2', android: 'business', web: 'business' }}
            tintColor={colors.textSecondary}
            size={48}
          />
          <Text style={[styles.stateText, { color: colors.text }]}>
            {search || status !== 'all' ? 'No matching shops' : 'No shops on the platform'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={shops}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          renderItem={({ item }) => (
            <TouchableOpacity
              onPress={() =>
                router.push({ pathname: '/admin/shops/[id]', params: { id: item.id } })
              }
            >
              <Card style={styles.shopCard}>
                <View style={styles.shopCardHeader}>
                  <SymbolView
                    name={{ ios: 'building.2', android: 'business', web: 'business' }}
                    tintColor={colors.primary}
                    size={22}
                  />
                  <View
                    style={[
                      styles.statusPill,
                      {
                        backgroundColor:
                          item.status === 'SUSPENDED' ? colors.error : colors.success,
                      },
                    ]}
                  >
                    <Text style={styles.statusPillText}>
                      {item.status ?? 'ACTIVE'}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.shopName, { color: colors.text }]}>{item.name}</Text>
                <Text style={[styles.shopMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                  {item.owner ? `Owner: ${item.owner.name}` : 'No active owner'}
                </Text>
                <Text style={[styles.shopMeta, { color: colors.textSecondary }]}>
                  {item.memberCount} member{item.memberCount === 1 ? '' : 's'}
                  {item.currency ? ` • ${item.currency}` : ''}
                  {` • ${item.saleCount} sales`}
                </Text>
              </Card>
            </TouchableOpacity>
          )}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  count: { fontSize: 13, marginTop: 2, marginBottom: 12 },
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
    marginBottom: 10,
  },
  filterRow: { flexDirection: 'row', gap: 8, marginBottom: 4 },
  chip: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 12, paddingVertical: 6 },
  listContent: { padding: 20, paddingTop: 8 },
  shopCard: { marginBottom: 6, padding: 10 },
  shopCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 6,
  },
  shopName: { fontSize: 16, fontWeight: '700', marginBottom: 2 },
  shopMeta: { fontSize: 13 },
  statusPill: {
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusPillText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700' },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
