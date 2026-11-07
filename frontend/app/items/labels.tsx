import React, { useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Button, Card } from '@/src/components/common';
import { useAuth } from '@/src/contexts/AuthContext';
import { itemsApi } from '@/src/services/api/itemsApi';
import { productsApi } from '@/src/services/api/productsApi';
import { Item } from '@/src/features/items/types/item';
import { PrintPreviewScreen, LabelData } from '@/src/features/printer';

const STATUS_OPTIONS = ['all', 'IN_STOCK', 'SOLD', 'RETURNED', 'DAMAGED', 'LOST'];

const itemToLabelData = (item: Item, categoryName?: string): LabelData => ({
  id: item.publicIdentifier,
  name: item.product?.name ?? 'Unknown Product',
  price: item.sellingPrice ?? item.product?.defaultSellingPrice ?? 0,
  qrCode: item.uniqueQrCode,
  category: categoryName,
  serialNumber: item.uniqueQrCode,
});

export default function ItemLabelsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { currentShop } = useAuth();
  const { ids } = useLocalSearchParams<{ ids?: string }>();

  const [items, setItems] = useState<Item[]>([]);
  const [categoryNames, setCategoryNames] = useState<Record<string, string>>({});
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [statusFilter, setStatusFilter] = useState('all');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [previewLabels, setPreviewLabels] = useState<LabelData[] | null>(null);

  const isOwner = currentShop?.role === 'OWNER';

  const loadData = async () => {
    if (!currentShop) return;
    try {
      setError(null);
      const [itemsResult, products] = await Promise.all([
        itemsApi.getItems(currentShop.id),
        productsApi.getProducts({ shopId: currentShop.id }).catch(() => [] as any[]),
      ]);
      const allItems = itemsResult.items || [];
      setItems(allItems);

      const map: Record<string, string> = {};
      for (const product of products as any[]) {
        if (product?.id && product?.category) {
          map[product.id] = product.category;
        }
      }
      setCategoryNames(map);

      // Preselect items passed via ?ids= (e.g. right after registration)
      if (ids) {
        const wanted = new Set(ids.split(',').map((id) => id.trim()).filter(Boolean));
        setSelectedIds(new Set(allItems.filter((item) => wanted.has(item.id)).map((item) => item.id)));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load items');
    } finally {
      setIsLoading(false);
    }
  };

  React.useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentShop]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadData();
    setIsRefreshing(false);
  };

  const filteredItems = useMemo(
    () => (statusFilter === 'all' ? items : items.filter((item) => item.status === statusFilter)),
    [items, statusFilter]
  );

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds]
  );

  const handlePrint = () => {
    const labels = selectedItems.map((item) =>
      itemToLabelData(item, item.productId ? categoryNames[item.productId] : undefined)
    );
    if (labels.length === 0) return;
    setPreviewLabels(labels);
  };

  if (!isOwner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.centered}>
          <SymbolView
            name={{ ios: 'lock', android: 'lock', web: 'lock' }}
            tintColor={colors.textSecondary}
            size={64}
          />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>Owners only</Text>
          <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
            Label printing is restricted to shop owners.
          </Text>
        </View>
      </View>
    );
  }

  if (previewLabels) {
    return (
      <PrintPreviewScreen
        type="labels"
        data={previewLabels}
        onClose={() => setPreviewLabels(null)}
      />
    );
  }

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>Print Labels</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          {selectedIds.size} of {items.length} items selected
        </Text>
      </View>

      <View style={styles.filterContainer}>
        <FlatList
          horizontal
          data={STATUS_OPTIONS}
          keyExtractor={(item) => item}
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[
                styles.filterChip,
                statusFilter === item && { backgroundColor: colors.primary },
              ]}
              onPress={() => setStatusFilter(item)}
            >
              <Text
                style={[
                  styles.filterText,
                  { color: statusFilter === item ? '#FFFFFF' : colors.textSecondary },
                ]}
              >
                {item === 'all' ? 'All' : item.replace('_', ' ')}
              </Text>
            </TouchableOpacity>
          )}
          showsHorizontalScrollIndicator={false}
        />
      </View>

      {error ? (
        <View style={styles.errorContainer}>
          <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
          <Button title="Retry" onPress={loadData} variant="outline" />
        </View>
      ) : filteredItems.length === 0 ? (
        <View style={styles.centered}>
          <SymbolView
            name={{ ios: 'tag', android: 'label', web: 'label' }}
            tintColor={colors.textSecondary}
            size={64}
          />
          <Text style={[styles.emptyTitle, { color: colors.text }]}>No items found</Text>
          <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
            Register inventory items to print their QR labels.
          </Text>
        </View>
      ) : (
        <FlatList
          data={filteredItems}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />
          }
          renderItem={({ item }) => {
            const checked = selectedIds.has(item.id);
            return (
              <TouchableOpacity
                style={[
                  styles.itemRow,
                  { backgroundColor: colors.card, borderColor: checked ? colors.primary : colors.border },
                  checked && { borderWidth: 2 },
                ]}
                onPress={() => toggleItem(item.id)}
                activeOpacity={0.7}
              >
                <SymbolView
                  name={
                    checked
                      ? { ios: 'checkmark.square.fill', android: 'check_box', web: 'check_box' }
                      : { ios: 'square', android: 'check_box_outline_blank', web: 'check_box_outline_blank' }
                  }
                  tintColor={checked ? colors.primary : colors.textSecondary}
                  size={24}
                />
                <View style={styles.itemInfo}>
                  <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={1}>
                    {item.product?.name ?? 'Unknown Product'}
                  </Text>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]} numberOfLines={1}>
                    {item.publicIdentifier} · {item.uniqueQrCode}
                  </Text>
                </View>
                <Text style={[styles.itemStatus, { color: colors.textSecondary }]}>
                  {item.status.replace('_', ' ')}
                </Text>
              </TouchableOpacity>
            );
          }}
          ListFooterComponent={
            <View style={styles.footerActions}>
              <Button
                title={`Select visible (${filteredItems.length})`}
                onPress={() =>
                  setSelectedIds((prev) => {
                    const next = new Set(prev);
                    filteredItems.forEach((item) => next.add(item.id));
                    return next;
                  })
                }
                variant="outline"
              />
              <Button
                title="Clear selection"
                onPress={() => setSelectedIds(new Set())}
                variant="outline"
              />
              <Button
                title={selectedIds.size > 0 ? `Print ${selectedIds.size} label${selectedIds.size === 1 ? '' : 's'}` : 'Print Labels'}
                onPress={handlePrint}
                disabled={selectedIds.size === 0}
                icon={{ ios: 'printer', android: 'print', web: 'print' }}
              />
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 8,
  },
  title: {
    fontSize: 24,
    fontWeight: '700',
  },
  subtitle: {
    fontSize: 14,
    marginTop: 4,
  },
  filterContainer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: '#E2E8F0',
  },
  filterChip: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: '#F1F5F9',
    marginRight: 8,
  },
  filterText: {
    fontSize: 12,
    fontWeight: '600',
  },
  listContent: {
    padding: 20,
    paddingBottom: 40,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: 1,
    padding: 14,
    marginBottom: 10,
    gap: 12,
  },
  itemInfo: {
    flex: 1,
  },
  itemName: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 2,
  },
  itemMeta: {
    fontSize: 11,
    fontFamily: 'monospace',
  },
  itemStatus: {
    fontSize: 11,
    fontWeight: '600',
  },
  footerActions: {
    gap: 12,
    marginTop: 16,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    textAlign: 'center',
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 32,
    gap: 16,
  },
  errorText: {
    fontSize: 15,
    textAlign: 'center',
  },
});
