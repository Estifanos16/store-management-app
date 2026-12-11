import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

export default function AdminSupportScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'questionmark.circle', android: 'help', web: 'help' }}
            tintColor={colors.textSecondary}
            size={48}
          />
          <Text style={[styles.title, { color: colors.text }]}>Support</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Support request management is not available yet
          </Text>
        </View>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>No ticket system</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            There is no support ticket backend in the platform yet, so requests cannot be
            created, assigned or tracked here.
          </Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            Shop and user issues can still be investigated through the Shops, Users and
            Audit sections, which show real account and activity data.
          </Text>
        </Card>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { padding: 20, flexGrow: 1 },
  header: { alignItems: 'center', paddingVertical: 40 },
  title: { fontSize: 22, fontWeight: '700', marginTop: 16 },
  subtitle: { fontSize: 14, marginTop: 6, textAlign: 'center', paddingHorizontal: 24 },
  card: { padding: 16 },
  cardTitle: { fontSize: 16, fontWeight: '700', marginBottom: 8 },
  cardBody: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
});
