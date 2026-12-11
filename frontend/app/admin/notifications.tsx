import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminNotification } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';
import { formatAuditTimestampShort } from '@/src/utils/auditLog';

const SEVERITY_COLORS: Record<string, { bg: string; fg: string }> = {
  INFO: { bg: 'rgba(59,130,246,0.12)', fg: '#3B82F6' },
  WARNING: { bg: 'rgba(245,158,11,0.15)', fg: '#D97706' },
  CRITICAL: { bg: 'rgba(239,68,68,0.12)', fg: '#DC2626' },
};

export default function AdminNotificationsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [notifications, setNotifications] = useState<AdminNotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await adminApi.getNotifications();
      setNotifications(data.notifications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load notifications');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(load, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await load();
  };

  const renderItem = ({ item }: { item: AdminNotification }) => {
    const severity = SEVERITY_COLORS[item.severity] ?? SEVERITY_COLORS.INFO;
    return (
      <Card style={styles.card}>
        <View style={styles.cardHeader}>
          <View style={[styles.severityDot, { backgroundColor: severity.fg }]} />
          <Text style={[styles.title, { color: colors.text }]}>{item.title}</Text>
          <Text style={[styles.time, { color: colors.textSecondary }]}>
            {formatAuditTimestampShort(item.createdAt)}
          </Text>
        </View>
        {item.body ? (
          <Text style={[styles.body, { color: colors.textSecondary }]}>{item.body}</Text>
        ) : null}
        <Text style={[styles.kind, { color: colors.textSecondary }]}>
          {item.kind === 'announcement' ? 'Announcement' : 'Platform event'}
        </Text>
      </Card>
    );
  };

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
        <Text style={[styles.headerTitle, { color: colors.text }]}>Notifications</Text>
        <Text style={[styles.headerSub, { color: colors.textSecondary }]}>
          Announcements and sensitive platform events
        </Text>
      </View>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={load}>
            Tap to retry
          </Text>
        </View>
      ) : (
        <FlatList
          data={notifications}
          keyExtractor={(item) => item.id}
          renderItem={renderItem}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'bell', android: 'notifications', web: 'notifications' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No notifications yet</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  headerTitle: { fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
  headerSub: { fontSize: 13, marginTop: 4 },
  list: { padding: 20, paddingTop: 8 },
  card: { padding: 14, marginBottom: 10 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  severityDot: { width: 8, height: 8, borderRadius: 4 },
  title: { flex: 1, fontSize: 15, fontWeight: '700' },
  time: { fontSize: 11 },
  body: { fontSize: 13, marginTop: 8, lineHeight: 18 },
  kind: { fontSize: 11, marginTop: 8, textTransform: 'uppercase', letterSpacing: 0.4 },
  stateContainer: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
