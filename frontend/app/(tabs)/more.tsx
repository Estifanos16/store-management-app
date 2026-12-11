import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { useAuth } from '@/src/contexts/AuthContext';
import { Card } from '@/src/components/common';

interface MenuItem {
  label: string;
  route: string;
  icon: { ios: string; android: string; web: string };
  ownerOnly?: boolean;
}

const MENU: { title: string; items: MenuItem[] }[] = [
  {
    title: 'Manage',
    items: [
      { label: 'Sales History', route: '/sales', icon: { ios: 'clock', android: 'history', web: 'history' }, ownerOnly: true },
      { label: 'Items', route: '/items', icon: { ios: 'shippingbox', android: 'inventory_2', web: 'inventory_2' }, ownerOnly: true },
      { label: 'Expenses', route: '/expenses', icon: { ios: 'receipt', android: 'receipt_long', web: 'receipt_long' }, ownerOnly: true },
      { label: 'Print Labels', route: '/print-test', icon: { ios: 'printer', android: 'print', web: 'print' }, ownerOnly: true },
    ],
  },
  {
    title: 'Sell',
    items: [
      { label: 'Scan Item', route: '/scanner', icon: { ios: 'barcode', android: 'qr_code_scanner', web: 'qr_code_scanner' } },
      { label: 'Returns', route: '/returns', icon: { ios: 'arrow.uturn.backward', android: 'assignment_return', web: 'assignment_return' } },
    ],
  },
  {
    title: 'Account',
    items: [
      { label: 'Edit Profile', route: '/profile', icon: { ios: 'person.crop.circle', android: 'account_circle', web: 'account_circle' } },
      { label: 'Settings', route: '/modal', icon: { ios: 'gearshape', android: 'settings', web: 'settings' } },
    ],
  },
];

export default function MoreScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];
  const { isOwner, shops } = useAuth();

  const canSwitchShop = shops.length > 1;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {MENU.map((section) => {
          const items = section.items.filter((item) => !item.ownerOnly || isOwner);
          if (items.length === 0) return null;
          return (
            <View key={section.title} style={styles.section}>
              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>{section.title}</Text>
              <Card style={styles.card}>
                {items.map((item, i) => (
                  <TouchableOpacity
                    key={item.route}
                    style={[
                      styles.row,
                      i < items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
                    ]}
                    onPress={() => router.push(item.route as any)}
                    activeOpacity={0.7}
                  >
                    <SymbolView name={item.icon as any} tintColor={colors.primary} size={22} />
                    <Text style={[styles.rowLabel, { color: colors.text }]}>{item.label}</Text>
                    <SymbolView
                      name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                      tintColor={colors.textSecondary}
                      size={18}
                    />
                  </TouchableOpacity>
                ))}
              </Card>
            </View>
          );
        })}

        {canSwitchShop && (
          <View style={styles.section}>
            <Card style={styles.card}>
              <TouchableOpacity
                style={styles.row}
                onPress={() => router.push('/shop-selection')}
                activeOpacity={0.7}
              >
                <SymbolView
                  name={{ ios: 'storefront', android: 'store', web: 'store' }}
                  tintColor={colors.primary}
                  size={22}
                />
                <Text style={[styles.rowLabel, { color: colors.text }]}>Switch Shop</Text>
                <SymbolView
                  name={{ ios: 'chevron.right', android: 'chevron_right', web: 'chevron_right' }}
                  tintColor={colors.textSecondary}
                  size={18}
                />
              </TouchableOpacity>
            </Card>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, paddingBottom: 40 },
  section: { marginBottom: 20 },
  sectionTitle: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: 8,
    marginLeft: 4,
  },
  card: { paddingVertical: 4, paddingHorizontal: 16 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
  },
  rowLabel: { flex: 1, fontSize: 15, fontWeight: '500', marginLeft: 12 },
});
