import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Keyboard,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminShopListItem, AdminUser } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

export default function AdminSearchScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [query, setQuery] = useState('');
  const [shops, setShops] = useState<AdminShopListItem[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const debounce = useRef<ReturnType<typeof setTimeout> | null>(null);

  const runSearch = useCallback(async (q: string) => {
    const term = q.trim();
    if (!term) {
      setShops([]);
      setUsers([]);
      setSearched(false);
      return;
    }
    setIsSearching(true);
    try {
      const [shopResult, userResult] = await Promise.all([
        adminApi.getShops({ q: term, pageSize: 10 }),
        adminApi.getUsers({ q: term, pageSize: 10 }),
      ]);
      setShops(shopResult.shops);
      setUsers(userResult.users);
      setSearched(true);
    } catch {
      setShops([]);
      setUsers([]);
      setSearched(true);
    } finally {
      setIsSearching(false);
    }
  }, []);

  useEffect(() => {
    if (debounce.current) clearTimeout(debounce.current);
    debounce.current = setTimeout(() => runSearch(query), 350);
    return () => {
      if (debounce.current) clearTimeout(debounce.current);
    };
  }, [query, runSearch]);

  const empty = searched && shops.length === 0 && users.length === 0;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.searchWrap}>
        <SymbolView
          name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
          tintColor={colors.textSecondary}
          size={18}
        />
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Search shops, owners, users..."
          placeholderTextColor={colors.textSecondary}
          value={query}
          onChangeText={setQuery}
          autoCapitalize="none"
          autoFocus
          returnKeyType="search"
          onSubmitEditing={() => Keyboard.dismiss()}
        />
        {isSearching && <ActivityIndicator size="small" color={colors.primary} />}
      </View>

      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
        {empty && (
          <View style={styles.stateContainer}>
            <SymbolView
              name={{ ios: 'magnifyingglass', android: 'search', web: 'search' }}
              tintColor={colors.textSecondary}
              size={48}
            />
            <Text style={[styles.stateText, { color: colors.text }]}>No results for &quot;{query.trim()}&quot;</Text>
          </View>
        )}

        {shops.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Shops</Text>
            <Card style={styles.card}>
              {shops.map((shop, i) => (
                <TouchableOpacity
                  key={shop.id}
                  style={[styles.row, i < shops.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
                  onPress={() => router.push({ pathname: '/admin/shops/[id]', params: { id: shop.id } })}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: colors.text }]}>{shop.name}</Text>
                    <Text style={[styles.rowSub, { color: colors.textSecondary }]} numberOfLines={1}>
                      {shop.owner ? `Owner: ${shop.owner.name}` : 'No active owner'}
                      {shop.status === 'SUSPENDED' ? '  •  Suspended' : ''}
                    </Text>
                  </View>
                  <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} tintColor={colors.textSecondary} size={18} />
                </TouchableOpacity>
              ))}
            </Card>
          </>
        )}

        {users.length > 0 && (
          <>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Users</Text>
            <Card style={styles.card}>
              {users.map((user, i) => (
                <TouchableOpacity
                  key={user.id}
                  style={[styles.row, i < users.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border }]}
                  onPress={() => router.push({ pathname: '/admin/users/[id]', params: { id: user.id } })}
                >
                  <View style={styles.rowText}>
                    <Text style={[styles.rowTitle, { color: colors.text }]}>{user.name}</Text>
                    <Text style={[styles.rowSub, { color: colors.textSecondary }]} numberOfLines={1}>
                      {user.email}
                      {user.platformRole === 'SUPERADMIN' ? '  •  Super Admin' : ''}
                      {!user.active ? '  •  Suspended' : user.archivedAt ? '  •  Archived' : ''}
                    </Text>
                  </View>
                  <SymbolView name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }} tintColor={colors.textSecondary} size={18} />
                </TouchableOpacity>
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
  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  search: {
    flex: 1,
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  scroll: { padding: 20, paddingTop: 4 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: { paddingVertical: 4, paddingHorizontal: 16, marginBottom: 20 },
  row: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12 },
  rowText: { flex: 1, marginRight: 8 },
  rowTitle: { fontSize: 15, fontWeight: '600' },
  rowSub: { fontSize: 13, marginTop: 2 },
  stateContainer: { alignItems: 'center', paddingVertical: 60 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
});
