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
import { shopsApi, ShopSummary } from '@/src/services/api/shopsApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

export default function AdminShopsScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [shops, setShops] = useState<ShopSummary[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');

  const loadShops = useCallback(async () => {
    try {
      setError(null);
      const data = await shopsApi.getShops();
      setShops(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shops');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(loadShops, 0);
    return () => clearTimeout(timer);
  }, [loadShops]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadShops();
  };

  const filtered = shops.filter(
    (shop) =>
      !search.trim() ||
      shop.name.toLowerCase().includes(search.trim().toLowerCase()) ||
      (shop.currency ?? '').toLowerCase().includes(search.trim().toLowerCase()),
  );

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
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search shops..."
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
        />
      </View>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={loadShops}>
            Tap to retry
          </Text>
        </View>
      ) : filtered.length === 0 ? (
        <View style={styles.stateContainer}>
          <SymbolView
            name={{ ios: 'building.2', android: 'business', web: 'business' }}
            tintColor={colors.textSecondary}
            size={48}
          />
          <Text style={[styles.stateText, { color: colors.text }]}>
            {search ? 'No matching shops' : 'No shops on the platform'}
          </Text>
        </View>
      ) : (
        <FlatList
          data={filtered}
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
                <Text style={[styles.shopMeta, { color: colors.textSecondary }]}>
                  {item.memberCount ?? 0} member{(item.memberCount ?? 0) === 1 ? '' : 's'}
                  {item.currency ? ` • ${item.currency}` : ''}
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
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5, marginBottom: 12 },
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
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
