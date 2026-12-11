import React from 'react';
import { View, Text, ScrollView, StyleSheet } from 'react-native';
import { SymbolView } from 'expo-symbols';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

export default function AdminSubscriptionsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.header}>
          <SymbolView
            name={{ ios: 'repeat', android: 'autorenew', web: 'autorenew' }}
            tintColor={colors.textSecondary}
            size={48}
          />
          <Text style={[styles.title, { color: colors.text }]}>Subscriptions</Text>
          <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
            Subscription plans and billing are not available yet
          </Text>
        </View>

        <Card style={styles.card}>
          <Text style={[styles.cardTitle, { color: colors.text }]}>Not integrated</Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            The platform does not currently have subscription plans, billing cycles or a payment
            provider. Shops are not billed through the app, so there is no subscription or
            renewal data to display.
          </Text>
          <Text style={[styles.cardBody, { color: colors.textSecondary }]}>
            When a billing integration is added, plan management, subscription status and
            renewal information will appear here.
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
