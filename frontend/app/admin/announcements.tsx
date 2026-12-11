import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  FlatList,
  TouchableOpacity,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  Alert,
  Modal,
  ScrollView,
} from 'react-native';
import { SymbolView } from 'expo-symbols';
import { adminApi, AdminAnnouncement } from '@/src/services/api/adminApi';
import Colors from '@/constants/Colors';
import { useColorScheme } from '@/components/useColorScheme';
import { Card, Button } from '@/src/components/common';
import { formatAuditTimestampShort } from '@/src/utils/auditLog';

const SEVERITIES: { value: 'INFO' | 'WARNING' | 'CRITICAL'; label: string }[] = [
  { value: 'INFO', label: 'Info' },
  { value: 'WARNING', label: 'Warning' },
  { value: 'CRITICAL', label: 'Critical' },
];

const severityColor = (severity: string, colors: any) =>
  severity === 'CRITICAL' ? colors.error : severity === 'WARNING' ? colors.warning : colors.primary;

export default function AdminAnnouncementsScreen() {
  const colorScheme = useColorScheme();
  const colors = Colors[colorScheme];

  const [announcements, setAnnouncements] = useState<AdminAnnouncement[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<AdminAnnouncement | null>(null);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [severity, setSeverity] = useState<'INFO' | 'WARNING' | 'CRITICAL'>('INFO');
  const [published, setPublished] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const data = await adminApi.getAnnouncements();
      setAnnouncements(data.announcements);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load announcements');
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

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setBody('');
    setSeverity('INFO');
    setPublished(false);
    setShowForm(true);
  };

  const openEdit = (item: AdminAnnouncement) => {
    setEditing(item);
    setTitle(item.title);
    setBody(item.body);
    setSeverity(item.severity);
    setPublished(item.published);
    setShowForm(true);
  };

  const handleSave = async () => {
    if (title.trim().length < 3 || body.trim().length === 0) {
      Alert.alert('Missing fields', 'Title must be at least 3 characters and body is required.');
      return;
    }
    setIsSaving(true);
    try {
      if (editing) {
        await adminApi.updateAnnouncement(editing.id, { title: title.trim(), body: body.trim(), severity, published });
      } else {
        await adminApi.createAnnouncement({ title: title.trim(), body: body.trim(), severity, published });
      }
      setShowForm(false);
      await load();
    } catch (err) {
      Alert.alert('Save failed', err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = (item: AdminAnnouncement) => {
    Alert.alert('Delete announcement', `Delete "${item.title}"? This cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            await adminApi.deleteAnnouncement(item.id);
            await load();
          } catch (err) {
            Alert.alert('Delete failed', err instanceof Error ? err.message : 'An error occurred');
          }
        },
      },
    ]);
  };

  const togglePublish = async (item: AdminAnnouncement) => {
    try {
      await adminApi.updateAnnouncement(item.id, { published: !item.published });
      await load();
    } catch (err) {
      Alert.alert('Update failed', err instanceof Error ? err.message : 'An error occurred');
    }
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
        <Text style={[styles.title, { color: colors.text }]}>Announcements</Text>
        <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
          Platform notices shown in the admin notification feed
        </Text>
        <Button
          title="New Announcement"
          onPress={openCreate}
          icon={{ ios: 'plus', android: 'add', web: 'add' }}
          style={styles.newButton}
        />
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
          data={announcements}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={handleRefresh} />}
          ListEmptyComponent={
            <View style={styles.stateContainer}>
              <SymbolView
                name={{ ios: 'megaphone', android: 'campaign', web: 'campaign' }}
                tintColor={colors.textSecondary}
                size={48}
              />
              <Text style={[styles.stateText, { color: colors.text }]}>No announcements yet</Text>
            </View>
          }
          renderItem={({ item }) => (
            <Card style={styles.card}>
              <View style={styles.cardHeader}>
                <View style={[styles.severityBadge, { borderColor: severityColor(item.severity, colors) }]}>
                  <Text style={[styles.severityText, { color: severityColor(item.severity, colors) }]}>
                    {item.severity}
                  </Text>
                </View>
                <View style={[styles.publishedBadge, { backgroundColor: item.published ? colors.success + '22' : colors.border }]}>
                  <Text style={[styles.publishedText, { color: item.published ? colors.success : colors.textSecondary }]}>
                    {item.published ? 'Published' : 'Draft'}
                  </Text>
                </View>
              </View>
              <Text style={[styles.cardTitle, { color: colors.text }]}>{item.title}</Text>
              <Text style={[styles.cardBody, { color: colors.textSecondary }]} numberOfLines={3}>
                {item.body}
              </Text>
              <Text style={[styles.meta, { color: colors.textSecondary }]}>
                {formatAuditTimestampShort(item.createdAt)}
                {item.createdBy ? ` • by ${item.createdBy.name}` : ''}
              </Text>
              <View style={styles.actions}>
                <TouchableOpacity style={styles.action} onPress={() => togglePublish(item)}>
                  <SymbolView
                    name={{ ios: item.published ? 'eye.slash' : 'eye', android: item.published ? 'visibility_off' : 'visibility', web: item.published ? 'visibility_off' : 'visibility' }}
                    tintColor={colors.primary}
                    size={16}
                  />
                  <Text style={[styles.actionText, { color: colors.primary }]}>
                    {item.published ? 'Unpublish' : 'Publish'}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.action} onPress={() => openEdit(item)}>
                  <SymbolView name={{ ios: 'pencil', android: 'edit', web: 'edit' }} tintColor={colors.primary} size={16} />
                  <Text style={[styles.actionText, { color: colors.primary }]}>Edit</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.action} onPress={() => handleDelete(item)}>
                  <SymbolView name={{ ios: 'trash', android: 'delete', web: 'delete' }} tintColor={colors.error} size={16} />
                  <Text style={[styles.actionText, { color: colors.error }]}>Delete</Text>
                </TouchableOpacity>
              </View>
            </Card>
          )}
        />
      )}

      <Modal visible={showForm} animationType="slide" transparent onRequestClose={() => setShowForm(false)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalCard, { backgroundColor: colors.card }]}>
            <ScrollView>
              <Text style={[styles.modalTitle, { color: colors.text }]}>
                {editing ? 'Edit Announcement' : 'New Announcement'}
              </Text>
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Title</Text>
              <TextInput
                style={[styles.input, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={title}
                onChangeText={setTitle}
                placeholder="Announcement title"
                placeholderTextColor={colors.textSecondary}
              />
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Message</Text>
              <TextInput
                style={[styles.input, styles.textArea, { backgroundColor: colors.background, borderColor: colors.border, color: colors.text }]}
                value={body}
                onChangeText={setBody}
                placeholder="Announcement body"
                placeholderTextColor={colors.textSecondary}
                multiline
              />
              <Text style={[styles.fieldLabel, { color: colors.textSecondary }]}>Severity</Text>
              <View style={styles.severityRow}>
                {SEVERITIES.map((s) => (
                  <TouchableOpacity
                    key={s.value}
                    style={[
                      styles.severityChip,
                      {
                        borderColor: colors.border,
                        backgroundColor: severity === s.value ? severityColor(s.value, colors) : colors.background,
                      },
                    ]}
                    onPress={() => setSeverity(s.value)}
                  >
                    <Text style={{ color: severity === s.value ? '#FFFFFF' : colors.text, fontSize: 13, fontWeight: '600' }}>
                      {s.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TouchableOpacity style={styles.publishToggle} onPress={() => setPublished(!published)}>
                <SymbolView
                  name={{ ios: published ? 'checkmark.square.fill' : 'square', android: published ? 'check_box' : 'check_box_outline_blank', web: published ? 'check_box' : 'check_box_outline_blank' }}
                  tintColor={published ? colors.primary : colors.textSecondary}
                  size={22}
                />
                <Text style={[styles.publishText, { color: colors.text }]}>Publish immediately</Text>
              </TouchableOpacity>
              <Button
                title={isSaving ? 'Saving...' : editing ? 'Save Changes' : 'Create Announcement'}
                onPress={handleSave}
                disabled={isSaving}
                style={styles.saveButton}
              />
              <Button title="Cancel" onPress={() => setShowForm(false)} variant="outline" />
            </ScrollView>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loading: { flex: 1, justifyContent: 'center' },
  header: { padding: 20, paddingBottom: 8 },
  title: { fontSize: 26, fontWeight: '700', letterSpacing: -0.5 },
  subtitle: { fontSize: 13, marginTop: 4, marginBottom: 12 },
  newButton: { marginTop: 4 },
  list: { padding: 20, paddingTop: 8 },
  card: { padding: 14, marginBottom: 10 },
  cardHeader: { flexDirection: 'row', gap: 8, marginBottom: 8 },
  severityBadge: { borderRadius: 8, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
  severityText: { fontSize: 11, fontWeight: '700' },
  publishedBadge: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 2 },
  publishedText: { fontSize: 11, fontWeight: '700' },
  cardTitle: { fontSize: 15, fontWeight: '700', marginBottom: 4 },
  cardBody: { fontSize: 13, lineHeight: 18 },
  meta: { fontSize: 11, marginTop: 8 },
  actions: { flexDirection: 'row', gap: 16, marginTop: 10 },
  action: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionText: { fontSize: 13, fontWeight: '600' },
  stateContainer: { alignItems: 'center', justifyContent: 'center', padding: 40, flex: 1 },
  stateText: { fontSize: 15, marginTop: 12, textAlign: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', marginTop: 12 },
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  modalCard: { borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, maxHeight: '85%' },
  modalTitle: { fontSize: 20, fontWeight: '700', marginBottom: 16 },
  fieldLabel: { fontSize: 13, fontWeight: '600', marginBottom: 6, marginTop: 12 },
  input: { borderRadius: 12, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 10, fontSize: 15 },
  textArea: { minHeight: 100, textAlignVertical: 'top' },
  severityRow: { flexDirection: 'row', gap: 8 },
  severityChip: { borderRadius: 16, borderWidth: 1, paddingHorizontal: 14, paddingVertical: 7 },
  publishToggle: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 18, marginBottom: 8 },
  publishText: { fontSize: 15, fontWeight: '600' },
  saveButton: { marginTop: 8, marginBottom: 10 },
});
