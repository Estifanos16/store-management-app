import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useAuth } from '../src/contexts/AuthContext';
import { shopsApi, ShopSummary } from '../src/services/api/shopsApi';
import Colors from '../constants/Colors';
import { useColorScheme } from '../components/useColorScheme';
import { Card, Button } from '../src/components/common';

export default function ShopSelectionScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { user, shops, setCurrentShop, logout, isSuperAdmin } = useAuth();
  const [isLoading, setIsLoading] = useState(false);

  // SUPERADMIN has no shop memberships, so the membership-derived list is
  // always empty. Fetch the platform-wide shop list from GET /api/shops and
  // render it read-only — selecting a shop would imply a membership role
  // the backend does not grant.
  const [platformShops, setPlatformShops] = useState<ShopSummary[]>([]);
  const [platformLoading, setPlatformLoading] = useState(false);
  const [platformError, setPlatformError] = useState<string | null>(null);

  const loadPlatformShops = async () => {
    setPlatformLoading(true);
    setPlatformError(null);
    try {
      const data = await shopsApi.getShops();
      setPlatformShops(data);
    } catch (err) {
      setPlatformError(err instanceof Error ? err.message : 'Failed to load shops');
    } finally {
      setPlatformLoading(false);
    }
  };

  useEffect(() => {
    if (!isSuperAdmin) return;
    // Defer so the loading-state update is not synchronous in the effect body.
    const timer = setTimeout(loadPlatformShops, 0);
    return () => clearTimeout(timer);
  }, [isSuperAdmin]);

  const handleSelectShop = async (shop: any) => {
    // Defensive: the card is disabled for blocked shops, but never rely on
    // the UI alone — the backend also rejects entry.
    if (shop.status === 'SUSPENDED' || shop.membershipActive === false) return;
    setIsLoading(true);
    try {
      await setCurrentShop(shop);
      router.replace('/(tabs)');
    } catch (error) {
      console.error('Failed to select shop:', error);
    } finally {
      setIsLoading(false);
    }
  };

  const handleLogout = async () => {
    await logout();
    router.replace('/login');
  };

  if (!user) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'storefront', android: 'store', web: 'store' }}
            tintColor={colors.primary}
            size={64}
          />
          <Text style={[styles.greeting, { color: colors.textSecondary }]}>
            Welcome back
          </Text>
          <Text style={[styles.userName, { color: colors.text }]}>
            {user.name}
          </Text>
        </View>

        {/* Shop Selection — SUPERADMIN gets a read-only platform list */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          {isSuperAdmin ? 'All Shops' : 'Select a Shop'}
        </Text>

        {!isSuperAdmin && shops.length > 0 &&
          shops.every((s) => s.status === 'SUSPENDED' || s.membershipActive === false) && (
          <Text style={[styles.allBlockedText, { color: colors.textSecondary }]}>
            None of your shops are currently available. Contact the shop owner or administrator.
          </Text>
        )}

        {isSuperAdmin ? (
          platformLoading ? (
            <View style={styles.stateContainer}>
              <ActivityIndicator size="large" color={colors.primary} />
            </View>
          ) : platformError ? (
            <Card style={styles.emptyCard}>
              <SymbolView
                name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
                tintColor={colors.error}
                size={48}
              />
              <Text style={[styles.emptyText, { color: colors.text }]}>
                Failed to load shops
              </Text>
              <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
                {platformError}
              </Text>
              <View style={styles.retryButton}>
                <Button
                  title="Retry"
                  onPress={loadPlatformShops}
                  variant="outline"
                />
              </View>
            </Card>
          ) : platformShops.length === 0 ? (
            <Card style={styles.emptyCard}>
              <SymbolView
                name={{ ios: 'building.2', android: 'business', web: 'business' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.emptyText, { color: colors.text }]}>
                No shops on the platform
              </Text>
            </Card>
          ) : (
            platformShops.map((shop) => (
              <View
                key={shop.id}
                style={[styles.shopCard, { backgroundColor: colors.card, borderColor: colors.border }]}
              >
                <View style={styles.shopCardHeader}>
                  <SymbolView
                    name={{ ios: 'building.2', android: 'business', web: 'business' }}
                    tintColor={colors.primary}
                    size={32}
                  />
                  <View
                    style={[
                      styles.shopRoleBadge,
                      { backgroundColor: shop.status === 'SUSPENDED' ? colors.error : '#0F766E' },
                    ]}
                  >
                    <Text style={[styles.shopRoleText, { color: '#FFFFFF' }]}>
                      {shop.status ?? 'ACTIVE'}
                    </Text>
                  </View>
                </View>
                <Text style={[styles.shopName, { color: colors.text }]}>{shop.name}</Text>
                <Text style={[styles.shopCurrency, { color: colors.textSecondary }]}>
                  {shop.memberCount ?? 0} member{(shop.memberCount ?? 0) === 1 ? '' : 's'}
                  {shop.currency ? ` • ${shop.currency}` : ''}
                </Text>
              </View>
            ))
          )
        ) : shops.length === 0 ? (
          <Card style={styles.emptyCard}>
            <SymbolView
              name={{ ios: 'exclamationmark.triangle', android: 'warning', web: 'warning' }}
              tintColor={colors.warning}
              size={48}
            />
            <Text style={[styles.emptyText, { color: colors.text }]}>
              No shops available
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              Contact your administrator to get access to a shop
            </Text>
          </Card>
        ) : (
          shops.map((shop) => {
            const isSuspended = shop.status === 'SUSPENDED';
            const membershipBlocked = shop.membershipActive === false;
            const isBlocked = isSuspended || membershipBlocked;
            return (
            <TouchableOpacity
              key={shop.id}
              style={[
                styles.shopCard,
                { backgroundColor: colors.card, borderColor: colors.border },
                isBlocked && { opacity: 0.6 },
              ]}
              onPress={() => handleSelectShop(shop)}
              disabled={isLoading || isBlocked}
            >
              <View style={styles.shopCardHeader}>
                <SymbolView
                  name={{ ios: 'building.2', android: 'business', web: 'business' }}
                  tintColor={colors.primary}
                  size={32}
                />
                <View style={styles.badgeRow}>
                  {isSuspended && (
                    <View style={[styles.shopRoleBadge, { backgroundColor: colors.error }]}>
                      <Text style={[styles.shopRoleText, { color: '#FFFFFF' }]}>
                        Suspended
                      </Text>
                    </View>
                  )}
                  {membershipBlocked && (
                    <View style={[styles.shopRoleBadge, { backgroundColor: colors.neutralBg ?? colors.border }]}>
                      <Text style={[styles.shopRoleText, { color: colors.neutralText ?? colors.textSecondary }]}>
                        No Access
                      </Text>
                    </View>
                  )}
                  <View style={styles.shopRoleBadge}>
                    <Text style={[styles.shopRoleText, { color: '#FFFFFF' }]}>
                      {shop.role}
                    </Text>
                  </View>
                </View>
              </View>
              <Text style={[styles.shopName, { color: colors.text }]}>{shop.name}</Text>
              <Text style={[styles.shopCurrency, { color: colors.textSecondary }]}>
                Currency: {shop.currency}
              </Text>
              {isSuspended && (
                <Text style={[styles.suspendedText, { color: colors.error }]}>
                  This shop is suspended. Contact your administrator.
                </Text>
              )}
              {membershipBlocked && (
                <Text style={[styles.suspendedText, { color: colors.textSecondary }]}>
                  Your membership in this shop was deactivated. Contact the shop owner.
                </Text>
              )}
              {isLoading && (
                <ActivityIndicator size="small" color={colors.primary} style={styles.loading} />
              )}
            </TouchableOpacity>
            );
          })
        )}

        {/* Logout Button */}
        <View style={styles.logoutSection}>
          {isSuperAdmin && (
            <Button
              title="Open Admin Panel"
              onPress={() => router.push('/admin/overview')}
              variant="primary"
              icon={{ ios: 'slider.horizontal.3', android: 'tune', web: 'tune' }}
              style={styles.adminButton}
            />
          )}
          <Button
            title="Switch Account"
            onPress={handleLogout}
            variant="outline"
            icon={{ ios: 'arrow.right.square', android: 'exit_to_app', web: 'exit_to_app' }}
          />
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 20,
  },
  header: {
    alignItems: 'center',
    marginBottom: 32,
  },
  greeting: {
    fontSize: 15,
    marginTop: 16,
  },
  userName: {
    fontSize: 28,
    fontWeight: '700',
    marginTop: 4,
  },
  sectionTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 16,
  },
  allBlockedText: {
    fontSize: 14,
    marginBottom: 12,
  },
  emptyCard: {
    padding: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    marginTop: 16,
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    textAlign: 'center',
  },
  stateContainer: {
    paddingVertical: 48,
    alignItems: 'center',
  },
  retryButton: {
    marginTop: 16,
    alignSelf: 'stretch',
  },
  shopCard: {
    borderRadius: 16,
    padding: 20,
    marginBottom: 12,
    borderWidth: 1,
  },
  shopCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  badgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  shopRoleBadge: {
    backgroundColor: '#0F766E',
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 12,
  },
  shopRoleText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
  },
  shopName: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 4,
  },
  shopCurrency: {
    fontSize: 14,
  },
  suspendedText: {
    fontSize: 13,
    marginTop: 8,
    fontWeight: '600',
  },
  loading: {
    marginTop: 12,
  },
  logoutSection: {
    marginTop: 32,
  },
  adminButton: {
    marginBottom: 12,
  },
});
