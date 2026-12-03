import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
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
import { Card, Button } from '@/src/components/common';

const PAGE_SIZE = 20;

export default function AdminAuditScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [logs, setLogs] = useState<AdminAuditLog[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [actionFilter, setActionFilter] = useState('');
  const [debouncedFilter, setDebouncedFilter] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedFilter(actionFilter), 400);
    return () => clearTimeout(timer);
  }, [actionFilter]);

  const loadLogs = useCallback(async (targetPage: number) => {
    try {
      setError(null);
      const data = await adminApi.getAuditLogs({
        page: targetPage,
        pageSize: PAGE_SIZE,
        action: debouncedFilter || undefined,
      });
      setLogs(data.logs);
      setTotal(data.total);
      setPage(data.page);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit logs');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [debouncedFilter]);

  useEffect(() => {
    const timer = setTimeout(() => loadLogs(1), 0);
    return () => clearTimeout(timer);
  }, [loadLogs]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    await loadLogs(page);
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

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
        <Text style={[styles.title, { color: colors.text }]}>Audit Logs</Text>
        <TextInput
          style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border, color: colors.text }]}
          placeholder="Filter by action (e.g. shop.status.update)..."
          placeholderTextColor={colors.textSecondary}
          value={actionFilter}
          onChangeText={setActionFilter}
          autoCapitalize="none"
        />
      </View>

      {error ? (
        <View style={styles.stateContainer}>
          <Text style={[styles.stateText, { color: colors.error }]}>{error}</Text>
          <Text style={[styles.retryText, { color: colors.primary }]} onPress={() => loadLogs(page)}>
            Tap to retry
          </Text>
        </View>
      ) : (
        <FlatList
          data={logs}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'list.bullet.clipboard', android: 'assignment', web: 'assignment' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No audit entries</Text>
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
                  {[
                    resource,
                    detail,
                    item.action !== describeAuditAction(item) ? item.action : null,
                  ]
                    .filter(Boolean)
                    .join('  •  ')}
                </Text>
              </Card>
            );
          }}
          ListFooterComponent={
            totalPages > 1 ? (
              <View style={styles.pagination}>
                <Button
                  title="Previous"
                  onPress={() => loadLogs(page - 1)}
                  variant="outline"
                  disabled={page <= 1}
                  style={styles.pageButton}
                />
                <Text style={[styles.pageText, { color: colors.textSecondary }]}>
                  {page} / {totalPages}
                </Text>
                <Button
                  title="Next"
                  onPress={() => loadLogs(page + 1)}
                  variant="outline"
                  disabled={page >= totalPages}
                  style={styles.pageButton}
                />
              </View>
            ) : undefined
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
  title: { fontSize: 28, fontWeight: '700', letterSpacing: -0.5, marginBottom: 12 },
  search: {
    borderRadius: 12,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontSize: 15,
  },
  listContent: { padding: 20, paddingTop: 8 },
  logCard: { marginBottom: 10, padding: 14 },
  logTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  actionChip: { borderRadius: 10, paddingHorizontal: 10, paddingVertical: 4, flexShrink: 1, maxWidth: '75%' },
  actionChipText: { fontSize: 13, fontWeight: '700' },
  logTime: { fontSize: 12, flexShrink: 0, marginTop: 4 },
  logActor: { fontSize: 14, fontWeight: '600', marginTop: 8 },
  logMeta: { fontSize: 12, marginTop: 4 },
  pagination: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
    marginTop: 8,
    marginBottom: 16,
  },
  pageButton: { minHeight: 40, paddingVertical: 8, paddingHorizontal: 16 },
  pageText: { fontSize: 14, fontWeight: '600' },
  stateContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
});
