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
import { adminApi, AdminAuditLog } from '@/src/services/api/adminApi';
import {
  describeAuditAction,
  describeAuditDetail,
  describeAuditResource,
  auditActionTone,
  formatAuditTimestamp,
} from '@/src/utils/auditLog';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card } from '@/src/components/common';

// Audit actions that represent security- or access-relevant events. Derived
// from real AuditLog rows — nothing is fabricated.
const SECURITY_ACTION_PREFIXES = [
  'user.status',
  'user.archive',
  'user.restore',
  'shop.status',
  'member.',
  'announcement.',
];

const isSecurityEvent = (log: AdminAuditLog) =>
  SECURITY_ACTION_PREFIXES.some((prefix) => log.action.startsWith(prefix));

export default function AdminSecurityScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await adminApi.getAuditLogs({ page: 1, pageSize: 100 });
      setLogs(data.logs.filter(isSecurityEvent));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load security events');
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
        <Text style={[styles.title, { color: colors.text }]}>Security</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Access changes and sensitive platform events from the audit log
        </Text>
      </View>

      <Card style={[styles.noteCard, { backgroundColor: colors.warningBg }]}>
        <Text style={[styles.noteText, { color: colors.warningText }]}>
          Only administrative actions recorded in the audit log are shown. Individual
          sign-in attempts are not currently audited, so they cannot be reported here.
        </Text>
      </Card>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={load}>
            Tap to retry
          </Text>
        </View>
      ) : (
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'lock.shield', android: 'shield', web: 'shield' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No security events recorded</Text>
            </View>
          }
          renderItem={({ item }) => {
            const tone = auditActionTone(item);
            const toneColors = {
              success: { bg: colors.successBg, fg: colors.successText },
              warning: { bg: colors.warningBg, fg: colors.warningText },
              error: { bg: colors.errorBg, fg: colors.errorText },
              primary: { bg: colors.primary + '20', fg: colors.primary },
            }[tone];
            const detail = describeAuditDetail(item);
            const resource = describeAuditResource(item.resource);
            return (
              <Card style={styles.logCard}>
                <View style={styles.logTopRow}>
                  <View style={[styles.actionChip, { backgroundColor: toneColors.bg }]}>
                    <Text style={[styles.actionChipText, { color: toneColors.fg }]} numberOfLines={2}>
                      {describeAuditAction(item)}
                    </Text>
                  </View>
                  <Text style={[styles.logTime, { color: colors.textSecondary }]}>
                    {formatAuditTimestamp(item.createdAt)}
                  </Text>
                </View>
                <Text style={[styles.logActor, { color: colors.text }]}>
                  {item.actorEmail ?? item.actorUserId ?? 'system'}
                </Text>
                <Text style={[styles.logMeta, { color: colors.textSecondary }]}>
                  {[resource, detail].filter(Boolean).join('  •  ')}
                </Text>
              </Card>
            );
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 13, marginTop: 4 },
  noteCard: { marginHorizontal: 20, marginBottom: 8, padding: 12, borderRadius: 12 },
  noteText: { fontSize: 12, lineHeight: 17 },
  list: { padding: 20, paddingTop: 8 },
  logCard: { marginBottom: 10, padding: 14 },
  logTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  actionChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1, maxWidth: '75%' },
  actionChipText: { fontSize: 13, fontWeight: '700' },
  logTime: { fontSize: 12, flexShrink: 0, marginTop: 4 },
  logActor: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  logMeta: { fontSize: 12, marginTop: 4 },
  stateContainer: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
