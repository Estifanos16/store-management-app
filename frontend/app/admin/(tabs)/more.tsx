import React from 'react';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SymbolView } from 'expo-symbols';

import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

interface MenuItem {
  label: string;
  route: string;
  icon: { ios: string; android: string; web: string };
}

const MENU: { title: string; items: MenuItem[] }[] = [
  {
    title: 'Platform',
    items: [
      { label: 'Subscriptions', route: '/admin/subscriptions', icon: { ios: 'repeat', android: 'autorenew', web: 'autorenew' } },
      { label: 'Reports', route: '/admin/reports', icon: { ios: 'chart.xyaxis.line', android: 'show_chart', web: 'show_chart' } },
      { label: 'Transactions', route: '/admin/transactions', icon: { ios: 'creditcard', android: 'credit_card', web: 'credit_card' } },
      { label: 'Announcements', route: '/admin/announcements', icon: { ios: 'megaphone', android: 'campaign', web: 'campaign' } },
    ],
  },
  {
    title: 'Operations',
    items: [
      { label: 'Support', route: '/admin/support', icon: { ios: 'questionmark.circle', android: 'help', web: 'help' } },
      { label: 'Security', route: '/admin/security', icon: { ios: 'lock.shield', android: 'shield', web: 'shield' } },
    ],
  },
];

export default function AdminMoreScreen() {
  const router = useRouter();
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {MENU.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>{section.title}</Text>
            <Card style={styles.card}>
              {section.items.map((item, i) => (
                <TouchableOpacity
                  key={item.route}
                  style={[
                    styles.row,
                    i < section.items.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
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
        ))}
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
