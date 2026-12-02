import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminShopDetail } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';

export default function AdminShopDetailScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [shop, setShop] = useState<AdminShopDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpdating, setIsUpdating] = useState(false);

  const loadShop = useCallback(async () => {
    if (!id) return;
    try {
      setError(null);
      const data = await adminApi.getShop(id);
      setShop(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load shop');
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    const timer = setTimeout(loadShop, 0);
    return () => clearTimeout(timer);
  }, [loadShop]);

  const handleToggleStatus = () => {
    if (!shop) return;
    const next = shop.status === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED';
    const title = next === 'SUSPENDED' ? 'Suspend shop?' : 'Reactivate shop?';
    const message =
      next === 'SUSPENDED'
        ? `Suspending "${shop.name}" blocks all of its members from using shop features until reactivated.`
        : `Reactivate "${shop.name}"? Its members will regain access immediately.`;

    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: next === 'SUSPENDED' ? 'Suspend' : 'Reactivate',
        style: next === 'SUSPENDED' ? 'destructive' : 'default',
        onPress: async () => {
          setIsUpdating(true);
          try {
            const updated = await adminApi.updateShopStatus(shop.id, next);
            setShop(updated);
          } catch (err) {
            Alert.alert('Error', err instanceof Error ? err.message : 'Failed to update shop');
          } finally {
            setIsUpdating(false);
          }
        },
      },
    ]);
  };

  const formatCurrency = (amount: number | string) => `ETB ${Number(amount).toFixed(2)}`;

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  if (error || !shop) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>
            {error ?? 'Shop not found'}
          </Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={loadShop}>
            Tap to retry
          </Text>
          <Text style={[styles.retryText, { color: colors.textSecondary }]} onPress={() => router.back()}>
            Go back
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'building.2', android: 'business', web: 'business' }}
            tintColor={colors.primary}
            size={40}
          />
          <Text style={[styles.title, { color: colors.text }]}>{shop.name}</Text>
          <View
            style={[
              styles.statusPill,
              { backgroundColor: shop.status === 'SUSPENDED' ? colors.error : colors.success },
            ]}
          >
            <Text style={styles.statusPillText}>{shop.status}</Text>
          </View>
        </View>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Details</Text>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Currency</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.currency}</Text>
          </View>
          {shop.address ? (
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Address</Text>
              <Text style={[styles.rowValue, { color: colors.text }]}>{shop.address}</Text>
            </View>
          ) : null}
          {shop.phone ? (
            <View style={styles.row}>
              <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Phone</Text>
              <Text style={[styles.rowValue, { color: colors.text }]}>{shop.phone}</Text>
            </View>
          ) : null}
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Created</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>
              {new Date(shop.createdAt).toLocaleDateString()}
            </Text>
          </View>
        </Card>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Activity</Text>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Members</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.memberCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Products</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.productCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Items</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.itemCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Sold items</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.soldItemCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Completed sales</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{shop.saleCount}</Text>
          </View>
          <View style={styles.row}>
            <Text style={[styles.rowLabel, { color: colors.textSecondary }]}>Total revenue</Text>
            <Text style={[styles.rowValue, { color: colors.text }]}>{formatCurrency(Number(shop.totalRevenue))}</Text>
          </View>
        </Card>

        <Button
          title={shop.status === 'SUSPENDED' ? 'Reactivate Shop' : 'Suspend Shop'}
          onPress={handleToggleStatus}
          variant={shop.status === 'SUSPENDED' ? 'primary' : 'destructive'}
          disabled={isUpdating}
          style={styles.actionButton}
        />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  scrollContent: { padding: 20 },
  header: { alignItems: 'center', marginBottom: 20 },
  title: { fontSize: 24, fontWeight: '700', marginTop: 12, marginBottom: 8 },
  statusPill: { borderRadius: 12, paddingHorizontal: 12, paddingVertical: 5 },
  statusPillText: { color: '#FFFFFF', fontSize: 12, fontWeight: '700' },
  card: { padding: 16, marginBottom: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6 },
  rowLabel: { fontSize: 14 },
  rowValue: { fontSize: 14, fontWeight: '600', flexShrink: 1, textAlign: 'right' },
  actionButton: { marginBottom: 24 },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
