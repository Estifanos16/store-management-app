import { StyleSheet, View, Text, ScrollView, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/src/contexts/AuthContext';
import { useState, useEffect } from 'react';
import { reportsApi } from '@/src/services/api/reportsApi';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Button, StatTile, Card } from '@/src/components/common';

export default function DashboardScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const router = useRouter();
  const { isOwner, isSeller, isSuperAdmin, currentShop } = useAuth();

  const [dashboardData, setDashboardData] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadDashboard = async () => {
    if (!currentShop) {
      setDashboardData({});
      setIsLoading(false);
      return;
    }

    // Reports are owner-only; sellers get a minimal dashboard without
    // financial data instead of a failing API call.
    if (isSeller || isSuperAdmin) {
      setDashboardData({});
      setIsLoading(false);
      return;
    }

    try {
      setError(null);
      const data = await reportsApi.getDashboard(currentShop.id);
      setDashboardData(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard');
      setDashboardData({});
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [currentShop]);

  const formatCurrency = (amount: number) => {
    return `ETB ${amount.toFixed(2)}`;
  };

  if (isLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} style={styles.loading} />
      </View>
    );
  }

  // GET /reports/dashboard returns { inventory, financials } — all-time
  // totals. financials.revenue is GROSS (returns are not netted on this
  // endpoint) and financials.netProfit is only revenue − expenses — it does
  // NOT deduct cost of goods sold, so it must not be labeled "Net Profit".
  // True net profit (COGS- and return-adjusted) lives on /reports/profit.
  const inventory = dashboardData?.inventory || {};
  const financials = dashboardData?.financials || {};
  const revenue = financials.revenue || 0;
  const expenses = financials.expenses || 0;
  const inStockCount = inventory.inStock || 0;
  const returnedCount = inventory.returned || 0;
  const recentActivity = dashboardData?.recentActivity || [];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <Text style={[styles.greeting, { color: colors.textSecondary }]}>Welcome back</Text>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Dashboard</Text>
        </View>

        {error && (
          <Card style={styles.errorCard}>
            <Text style={[styles.errorText, { color: colors.error }]}>
              Using cached data: {error}
            </Text>
          </Card>
        )}

        {/* Summary Cards — sellers never see revenue/profit figures */}
        {isOwner && (
          <View style={styles.cardsContainer}>
            <StatTile
              title="Revenue"
              value={formatCurrency(revenue)}
              icon={{ ios: 'dollarsign.circle', android: 'attach_money', web: 'attach_money' }}
              color="primary"
            />
            <StatTile
              title="Expenses"
              value={formatCurrency(expenses)}
              icon={{ ios: 'chart.line.uptrend.xyaxis', android: 'assessment', web: 'assessment' }}
              color="success"
            />
          </View>
        )}

        {isOwner && (
          <View style={styles.cardsContainer}>
            <StatTile
              title="Items in Stock"
              value={inStockCount}
              icon={{ ios: 'cube', android: 'inventory', web: 'inventory' }}
              color="primary"
            />
            <StatTile
              title="Returned Items"
              value={returnedCount}
              icon={{ ios: 'arrow.uturn.backward', android: 'undo', web: 'undo' }}
              color="warning"
            />
          </View>
        )}

        {/* Quick Actions */}
        <View style={styles.actionsSection}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Quick Actions</Text>
          
          <Button
            title="Quick Scan"
            onPress={() => router.push('/(tabs)/two')}
            variant="accent"
            icon={{ ios: 'barcode', android: 'qr_code_scanner', web: 'qr_code_scanner' }}
            style={styles.actionButton}
          />
          
          <Button
            title="View Products"
            onPress={() => router.push('/(tabs)/products')}
            variant="outline"
            icon={{ ios: 'cube', android: 'inventory', web: 'inventory' }}
            style={styles.actionButton}
          />

          {isOwner && (
            <Button
              title="Team"
              onPress={() => router.push('/team')}
              variant="outline"
              icon={{ ios: 'person.2', android: 'group', web: 'group' }}
              style={styles.actionButton}
            />
          )}
        </View>

        {/* Recent Activity */}
        <View style={styles.activitySection}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Recent Activity</Text>
          
          {recentActivity.length === 0 ? (
            <Card style={styles.activityItem}>
              <Text style={[styles.activitySubtitle, { color: colors.textSecondary }]}>
                No recent activity
              </Text>
            </Card>
          ) : (
            recentActivity.map((activity: any, index: number) => (
              <Card key={index} style={styles.activityItem}>
                <View style={styles.activityContent}>
                  <Text style={[styles.activityTitle, { color: colors.text }]}>{activity.title}</Text>
                  <Text style={[styles.activitySubtitle, { color: colors.textSecondary }]}>
                    {activity.subtitle}
                  </Text>
                </View>
              </Card>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loading: {
    flex: 1,
    justifyContent: 'center',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  header: {
    marginBottom: 24,
  },
  greeting: {
    fontSize: 15,
    fontWeight: '500',
    marginBottom: 4,
  },
  headerTitle: {
    fontSize: 28,
    fontWeight: '700',
    letterSpacing: -0.5,
  },
  errorCard: {
    padding: 12,
    marginBottom: 16,
  },
  errorText: {
    fontSize: 13,
  },
  cardsContainer: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  actionsSection: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
    letterSpacing: -0.3,
  },
  actionButton: {
    marginBottom: 12,
  },
  activitySection: {
    marginBottom: 20,
  },
  activityItem: {
    marginBottom: 12,
  },
  activityContent: {
    flex: 1,
  },
  activityTitle: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 2,
  },
  activitySubtitle: {
    fontSize: 13,
  },
});
